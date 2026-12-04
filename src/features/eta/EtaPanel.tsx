import { useData } from '../../hooks/useData'
import { locationAge, date, time } from '../../lib/utils'
import { useEta } from './useEta'
export function EtaPanel({ tripId }: { tripId: string }) {
  const eta = useEta(tripId)
  return <EtaPanelContent tripId={tripId} eta={eta} />
}
export function EtaPanelContent({
  tripId,
  eta,
}: {
  tripId: string
  eta: ReturnType<typeof useEta>
}) {
  const { feed } = useData(),
    trip = feed.trips.find((t) => t.id === tripId),
    destination = feed.terminals.find((t) => t.id === trip?.destination_terminal_id),
    fix = feed.locations.find((l) => l.trip_id === tripId)
  const result = eta.result,
    source = result?.source ?? 'unavailable'
  return (
    <section className="eta-panel" aria-label="Destination terminal arrival" aria-live="polite">
      <strong>
        {eta.loading
          ? 'Calculating arrival'
          : source === 'ai'
            ? 'AI-Predicted Arrival'
            : source === 'approximate'
              ? 'Approximate Arrival'
              : 'Arrival Estimate Unavailable'}
      </strong>
      <p>Destination: {destination?.name ?? 'Terminal review required'}</p>
      <p>
        Scheduled arrival:{' '}
        {trip?.scheduled_arrival_at
          ? `${date(trip.scheduled_arrival_at)}, ${time(trip.scheduled_arrival_at)} PHT`
          : 'Not recorded'}
      </p>
      {result?.expected_arrival_at && (
        <p className="eta-minutes">
          Expected arrival: {date(result.expected_arrival_at)}, {time(result.expected_arrival_at)}{' '}
          PHT
        </p>
      )}
      {result?.minutes != null && <p>Remaining: {Math.ceil(result.minutes)} minutes</p>}
      {result?.road_distance_m != null && (
        <p>Remaining road distance: {(result.road_distance_m / 1000).toFixed(2)} km</p>
      )}
      {trip?.actual_arrival_at && (
        <p>
          Verified arrival: {date(trip.actual_arrival_at)}, {time(trip.actual_arrival_at)} PHT
        </p>
      )}
      <p>
        Prediction source:{' '}
        {source === 'ai'
          ? 'Trained Machine Learning Model'
          : source === 'approximate'
            ? 'Road routing'
            : 'Unavailable'}
      </p>
      <p>{eta.message}</p>
      {fix && (
        <p className="form-help">
          Reported bus GPS: {Number(fix.latitude).toFixed(6)}, {Number(fix.longitude).toFixed(6)}
        </p>
      )}
      <small>Last GPS update: {locationAge(fix?.updated_at)}</small>
    </section>
  )
}
