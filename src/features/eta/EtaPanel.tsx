import { useData } from '../../hooks/useData'
import { locationAge } from '../../lib/utils'
import type { Coordinate } from '../map/routeGeometry'
import { useEta } from './useEta'

export function EtaPanel({ tripId, pin }: { tripId: string; pin: Coordinate | null }) {
  const eta = useEta(tripId, pin)
  return <EtaPanelContent tripId={tripId} eta={eta} />
}
export function EtaPanelContent({
  tripId,
  eta,
}: {
  tripId: string
  eta: ReturnType<typeof useEta>
}) {
  const { feed } = useData()
  const { result, message } = eta
  const location = feed.locations.find((l) => l.trip_id === tripId)
  const updated = location?.updated_at
  const source = result?.source ?? 'unavailable'
  const title = eta.loading
    ? 'Calculating ETA'
    : source === 'ai'
      ? 'AI-Predicted Arrival'
      : source === 'approximate'
        ? 'Approximate ETA – Based on road routing'
        : 'ETA unavailable'
  return (
    <section className="eta-panel" aria-label="Pickup arrival estimate" aria-live="polite">
      <strong>{title}</strong>
      <p className="form-help">
        Prediction source:{' '}
        {source === 'ai'
          ? 'Trained Machine Learning Model'
          : source === 'approximate'
            ? 'Road routing'
            : 'Unavailable'}
      </p>
      {result?.minutes != null && (
        <p className="eta-minutes">
          Estimated arrival:{' '}
          {result.minutes < 1 ? 'Less than 1 minute' : `${Math.ceil(result.minutes)} min`}
        </p>
      )}
      {result?.road_distance_m != null && (
        <p>Remaining road distance: {(result.road_distance_m / 1000).toFixed(2)} km</p>
      )}
      <p>{message || result?.message}</p>
      {location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude) && (
        <p className="form-help">
          Reported bus GPS: {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
        </p>
      )}
      {result?.diagnostics && (
        <p className="form-help">
          Bus distance from route: {result.diagnostics.bus_offset_m ?? 'unknown'} m · Pickup
          distance from route: {result.diagnostics.pickup_offset_m ?? 'unknown'} m.
        </p>
      )}
      <small>Last GPS update: {locationAge(updated)}</small>
    </section>
  )
}
