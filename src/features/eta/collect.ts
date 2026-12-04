import { requireClient } from '../../lib/supabase/client'
const inFlight = new Map<string, Promise<string>>()
export function collectEtaObservations(tripId: string) {
  const previous = inFlight.get(tripId)
  if (previous) return previous
  const task = collect(tripId).finally(() => inFlight.delete(tripId))
  inFlight.set(tripId, task)
  return task
}
async function collect(tripId: string) {
  try {
    const { data, error } = await requireClient().functions.invoke('predict-eta', {
      body: { trip_id: tripId, action: 'collect' },
      signal: AbortSignal.timeout(30000),
    })
    if (error) throw error
    return data?.processed
      ? 'AI data: terminal observation recorded.'
      : `AI data: ${String(data?.reason ?? data?.message ?? data?.collection_status ?? 'waiting for valid terminal GPS and road data').replaceAll('_', ' ')}.`
  } catch {
    return 'AI collection unavailable. GPS continues; check terminal route diagnostics.'
  }
}
