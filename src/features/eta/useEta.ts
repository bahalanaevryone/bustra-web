import { useEffect, useState } from 'react'
import { useData } from '../../hooks/useData'
import { requireClient } from '../../lib/supabase/client'
import { checkFix, EtaUnavailable } from '../../../supabase/functions/_shared/eta'
import type { EtaResult } from '../../../supabase/functions/_shared/eta'
export interface TerminalPrediction extends EtaResult {
  delay?: { minutes: number; status: string; source: string; threshold_minutes: number } | null
  arrival_range?: {
    lower_minutes: number
    upper_minutes: number
    earliest_at: string
    latest_at: string
    target_coverage: number
    evaluated_coverage: number
  } | null
  range_reason?: string | null
  expected_arrival_at: string | null
  scheduled_arrival_at?: string | null
  destination?: { id: string; name: string }
}
const cache = new Map<string, { expires: number; value: Promise<TerminalPrediction> }>()
const pending = new Map<string, Promise<TerminalPrediction>>()
function prediction(trip: string, stamp: string): Promise<TerminalPrediction> {
  const key = `${trip}:${stamp}`,
    old = cache.get(key)
  if (old && old.expires > Date.now()) return old.value
  const running = pending.get(trip)
  if (running) return running.catch(() => undefined).then(() => prediction(trip, stamp))
  for (const [k, v] of cache) if (v.expires < Date.now()) cache.delete(k)
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  const value = (async () => {
    const { data, error } = await requireClient().functions.invoke<TerminalPrediction>(
      'predict-eta',
      { body: { trip_id: trip }, signal: AbortSignal.timeout(25000) },
    )
    if (error || !data || !['ai', 'approximate', 'unavailable'].includes(data.source))
      throw new Error('Arrival prediction unavailable. Try again shortly.')
    if (
      data.source !== 'unavailable' &&
      (data.status !== 'ok' ||
        !Number.isFinite(data.minutes) ||
        data.minutes! < 0 ||
        !Number.isFinite(data.road_distance_m) ||
        !data.expected_arrival_at ||
        !Number.isFinite(Date.parse(data.expected_arrival_at)) ||
        data.location_updated_at !== stamp ||
        (data.source === 'ai' && !data.model_version))
    )
      throw new Error('Invalid arrival response. Try again shortly.')
    if (data.source === 'unavailable' && data.minutes !== null)
      throw new Error('Invalid unavailable response.')
    const range = data.arrival_range
    if (
      range &&
      (data.source !== 'ai' ||
        ![
          range.lower_minutes,
          range.upper_minutes,
          range.target_coverage,
          range.evaluated_coverage,
        ].every(Number.isFinite) ||
        range.lower_minutes < 0 ||
        range.upper_minutes > 720 ||
        range.upper_minutes < range.lower_minutes ||
        range.upper_minutes - range.lower_minutes > 180 ||
        range.target_coverage !== 0.8 ||
        range.evaluated_coverage < 0.75 ||
        range.evaluated_coverage > 1 ||
        !Number.isFinite(Date.parse(range.earliest_at)) ||
        !Number.isFinite(Date.parse(range.latest_at)) ||
        Date.parse(range.earliest_at) > Date.parse(range.latest_at))
    )
      throw new Error('Invalid arrival range. Try again shortly.')
    if (
      data.delay &&
      (!Number.isFinite(data.delay.minutes) ||
        data.delay.threshold_minutes !== 5 ||
        !['likely_late', 'expected_early', 'near_schedule'].includes(data.delay.status) ||
        data.delay.source !== (data.source === 'ai' ? 'trained_eta_model' : 'routing_comparison'))
    )
      throw new Error('Invalid schedule comparison. Try again shortly.')
    return data
  })()
  cache.set(key, { expires: Infinity, value })
  pending.set(trip, value)
  void value
    .then(() => {
      const entry = cache.get(key)
      if (entry?.value === value) entry.expires = Date.now() + 15000
    })
    .catch(() => undefined)
  void value
    .finally(() => {
      if (pending.get(trip) === value) pending.delete(trip)
    })
    .catch(() => undefined)
  void value.catch(() => cache.delete(key))
  return value
}
export function useEta(tripId: string) {
  const { feed } = useData(),
    trip = feed.trips.find((t) => t.id === tripId),
    fix = feed.locations.find((l) => l.trip_id === tripId)
  const key = `${tripId}:${fix?.updated_at}`,
    [tick, setTick] = useState(0),
    [state, setState] = useState<{ key: string; result?: TerminalPrediction; error?: string }>({
      key: '',
    })
  useEffect(() => {
    const timer = setInterval(() => setTick((x) => x + 1), 15000)
    const update = () => setTick((x) => x + 1)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  useEffect(() => {
    if (
      trip?.status !== 'active' ||
      trip.terminal_review_required ||
      !fix ||
      !navigator.onLine ||
      document.visibilityState !== 'visible'
    )
      return
    try {
      checkFix({ ...fix, accuracy_m: fix.accuracy_m ?? null, speed_kmh: fix.speed_kmh ?? null })
    } catch {
      return
    }
    let disposed = false
    void prediction(tripId, fix.updated_at)
      .then((result) => {
        if (!disposed) setState({ key, result })
      })
      .catch((e) => {
        if (!disposed) setState({ key, error: e.message })
      })
    return () => {
      disposed = true
    }
  }, [key, tick, trip?.status, trip?.terminal_review_required])
  if (trip?.terminal_review_required)
    return { message: 'This legacy schedule needs registered terminal and arrival-time review.' }
  if (trip?.status === 'arrived' || trip?.status === 'completed')
    return {
      message: trip.actual_arrival_at
        ? 'Terminal arrival verified.'
        : 'Trip finished without a verified terminal arrival.',
    }
  if (trip?.status !== 'active')
    return {
      message:
        'Predictions begin when the assigned driver starts the trip. Scheduled arrival is shown separately.',
    }
  if (!navigator.onLine)
    return { message: 'You are offline. Reconnect for a fresh arrival estimate.' }
  try {
    checkFix(
      fix ? { ...fix, accuracy_m: fix.accuracy_m ?? null, speed_kmh: fix.speed_kmh ?? null } : null,
    )
  } catch (e) {
    return { message: e instanceof EtaUnavailable ? e.message : 'Waiting for valid bus GPS.' }
  }
  if (state.key !== key) return { message: 'Calculating terminal arrival...', loading: true }
  return { result: state.result, message: state.error ?? state.result?.message }
}
