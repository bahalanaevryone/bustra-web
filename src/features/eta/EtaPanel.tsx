import { useData } from '../../hooks/useData'
import { locationAge, date, time } from '../../lib/utils'
import { useEta } from './useEta'
export function EtaPanel({ tripId, compact = false }: { tripId: string; compact?: boolean }) {
  const eta = useEta(tripId)
  return <EtaPanelContent tripId={tripId} eta={eta} compact={compact} />
}
export function EtaPanelContent({
  tripId,
  eta,
  compact = false,
}: {
  tripId: string
  eta: ReturnType<typeof useEta>
  compact?: boolean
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
      {!compact && (
        <p>
          Scheduled arrival:{' '}
          {trip?.scheduled_arrival_at
            ? `${date(trip.scheduled_arrival_at)}, ${time(trip.scheduled_arrival_at)} PHT`
            : 'Not recorded'}
        </p>
      )}
      {result?.expected_arrival_at && (
        <p className="eta-minutes">
          Expected arrival: {date(result.expected_arrival_at)}, {time(result.expected_arrival_at)}{' '}
          PHT
        </p>
      )}
      {result?.minutes != null && <p>Remaining: {Math.ceil(result.minutes)} minutes</p>}
      {result?.delay && (
        <p className="eta-delay">
          {result.delay.source === 'trained_eta_model'
            ? 'AI delay forecast'
            : 'Routing schedule comparison'}
          :{' '}
          {result.delay.status === 'likely_late'
            ? `About ${Math.max(0, result.delay.minutes)} minutes late`
            : result.delay.status === 'expected_early'
              ? `About ${Math.abs(result.delay.minutes)} minutes early`
              : 'Within 5 minutes of schedule'}
          .
        </p>
      )}
      {result?.source === 'ai' && result.arrival_range ? (
        <p>
          AI arrival range: {time(result.arrival_range.earliest_at)}–
          {time(result.arrival_range.latest_at)} PHT. 80% target range; measured test coverage{' '}
          {Math.round(result.arrival_range.evaluated_coverage * 100)}%.
        </p>
      ) : (
        result?.minutes != null && (
          <p className="form-help">AI arrival range is not available yet.</p>
        )
      )}
      {!compact && result?.road_distance_m != null && (
        <p>Remaining road distance: {(result.road_distance_m / 1000).toFixed(2)} km</p>
      )}
      {trip?.actual_arrival_at && (
        <p>
          Verified arrival: {date(trip.actual_arrival_at)}, {time(trip.actual_arrival_at)} PHT
        </p>
      )}
      {!compact && (
        <p>
          Prediction source:{' '}
          {source === 'ai'
            ? 'Trained Machine Learning Model'
            : source === 'approximate'
              ? 'Road routing'
              : 'Unavailable'}
        </p>
      )}
      <p>{eta.message}</p>
      {!compact && fix && (
        <p className="form-help">
          Reported bus GPS: {Number(fix.latitude).toFixed(6)}, {Number(fix.longitude).toFixed(6)}
        </p>
      )}
      <small>Last GPS update: {locationAge(fix?.updated_at)}</small>
    </section>
  )
}
