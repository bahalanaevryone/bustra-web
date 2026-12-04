import { useState } from 'react'
import type { Operations } from '../../hooks/useOperations'
import type { Coordinate } from '../map/routeGeometry'
import { useData } from '../../hooks/useData'
import { requireClient } from '../../lib/supabase/client'
import { Notice } from '../../components/ui'
import { errorMessage } from '../../lib/utils'
import { BusMap } from '../map/BusMap'
export function RouteDiagnostics({ data }: { data: Operations }) {
  const { feed } = useData(),
    [selected, setSelected] = useState(''),
    [state, setState] = useState<{
      trip: string
      message: string
      status: string
      route_path?: Coordinate[]
      diagnostics?: Record<string, unknown>
    }>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const trip =
    data.trips.find((t) => t.id === selected) ?? data.trips.find((t) => t.status === 'active')
  async function check() {
    if (!trip) return
    setBusy(true)
    setError('')
    try {
      const { data, error } = await requireClient().functions.invoke('predict-eta', {
        body: { trip_id: trip.id, action: 'diagnose' },
      })
      if (error) throw error
      setState({ ...data, trip: trip.id })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  const current = state?.trip === trip?.id ? state : undefined
  return (
    <section className="card eta-admin-panel" aria-label="Route and terminal GPS diagnostics">
      <div className="eta-admin-content">
        <h2>Route and destination-terminal GPS diagnostics</h2>
        <label className="field">
          <span>Trip to diagnose</span>
          <select value={trip?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
            <option value="">Choose active trip</option>
            {data.trips
              .filter((t) => t.status === 'active')
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {data.buses.find((b) => b.id === t.bus_id)?.plate_number} ·{' '}
                  {data.routes.find((r) => r.id === t.route_id)?.route_name}
                </option>
              ))}
          </select>
        </label>
        <button
          className="button button-outline"
          disabled={busy || !trip}
          onClick={() => void check()}
        >
          {busy ? 'Checking…' : 'Check terminal route'}
        </button>
        <p>
          Compare the registered terminals, actual road path and reported GPS. The 150 m corridor
          stays enforced. No passenger-selected coordinates are used.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        {current && (
          <>
            <p>
              {current.status}: {current.message}
            </p>
            <pre className="terminal-json">{JSON.stringify(current.diagnostics, null, 2)}</pre>
          </>
        )}
        <BusMap
          feed={{
            ...feed,
            trips: feed.trips.filter((t) => t.id === trip?.id),
            routes: feed.routes.map((r) =>
              r.id === trip?.route_id && current?.route_path
                ? { ...r, road_path: current.route_path }
                : r,
            ),
          }}
          selected={trip?.id}
        />
      </div>
    </section>
  )
}
