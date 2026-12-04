import { useEffect, useState } from 'react'
import { requireClient } from '../../lib/supabase/client'
import { errorMessage, locationAge, date, time } from '../../lib/utils'
import { Notice } from '../../components/ui'
interface Health {
  total_observations: number
  verified_arrivals: number
  completed_trips: number
  incomplete_observations: number
  rejected_checks: number
  rejection_reasons: Record<string, number>
  legacy_buses: number
  legacy_trips: number
  model: {
    status: string
    trained: boolean
    prediction_available: boolean
    range_available?: boolean
    version: string | null
    trained_at: string | null
    reason: string
    metrics: {
      training_trips: number
      holdout_trips: number
      model_mae_minutes: number
      routing_mae_minutes: number
    } | null
  }
  requirements: {
    minimum_observations: number
    minimum_completed_trips: number
    minimum_training_trips: number
    minimum_holdout_trips: number
  }
  active_trips: {
    trip_id: string
    bus: string
    demo_data: boolean
    terminal_review_required: boolean
    operator_authorized: boolean
    gps_updated_at: string | null
    gps_accuracy_m: number | null
    collection: { checked_at: string; status: string } | null
  }[]
}
export function AiStatus() {
  const [health, setHealth] = useState<Health>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [tick, setTick] = useState(0)
  useEffect(() => {
    let disposed = false
    setBusy(true)
    void requireClient()
      .functions.invoke<Health>('predict-eta', { body: { action: 'status' } })
      .then(({ data, error }) => {
        if (error || !data?.model)
          throw new Error('AI status unavailable. Check the backend deployment.')
        if (!disposed) {
          setHealth(data)
          setError('')
        }
      })
      .catch((e) => {
        if (!disposed) setError(errorMessage(e))
      })
      .finally(() => {
        if (!disposed) setBusy(false)
      })
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setTick((t) => t + 1)
    }, 30000)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [tick])
  return (
    <section className="card eta-admin-panel" aria-label="Admin AI Status">
      <div className="card-heading">
        <h2>Destination-terminal AI status</h2>
        <button
          className="button button-outline"
          disabled={busy}
          onClick={() => setTick((t) => t + 1)}
        >
          Refresh AI status
        </button>
      </div>
      <div className="eta-admin-content">
        {error && <Notice tone="error">{error}</Notice>}
        {health && (
          <>
            <Notice>
              <strong>Model: {health.model.status.replaceAll('_', ' ')}</strong>
              <p>{health.model.reason}</p>
            </Notice>
            <dl className="eta-diagnostics-grid">
              {Object.entries({
                'AI Model Status': health.model.trained ? 'Trained' : 'Untrained',
                'Total observations': health.total_observations,
                'Verified terminal observations': health.verified_arrivals,
                'Completed trips with usable samples': health.completed_trips,
                'Incomplete observations': health.incomplete_observations,
                'Rejected observation checks': health.rejected_checks,
                'Trips used for training': health.model.metrics?.training_trips ?? 0,
                'Evaluated trips': health.model.metrics?.holdout_trips ?? 0,
                'Latest training date': health.model.trained_at
                  ? `${date(health.model.trained_at)}, ${time(health.model.trained_at)} PHT`
                  : 'Not trained',
                'AI model version': health.model.version ?? 'Not activated',
                'Model MAE in minutes':
                  health.model.metrics?.model_mae_minutes.toFixed(2) ?? 'Not evaluated',
                'Routing baseline MAE':
                  health.model.metrics?.routing_mae_minutes.toFixed(2) ?? 'Not evaluated',
                'AI prediction availability': health.model.prediction_available
                  ? 'Available for supported terminal trips'
                  : 'Unavailable; routing fallback when GPS and roads are valid',
                'AI delay forecast': health.model.prediction_available
                  ? 'Derived from evaluated ETA; routing comparison is labelled separately'
                  : 'Not trained; routing schedule comparison remains available',
                'AI arrival range': health.model.range_available
                  ? 'Evaluated quantile range available for supported AI predictions'
                  : 'Not available; requires passing independent range evaluation',
              }).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p>
              Training needs {health.requirements.minimum_observations} verified observations from{' '}
              {health.requirements.minimum_completed_trips} completed real terminal trips; at least{' '}
              {health.requirements.minimum_training_trips} training and{' '}
              {health.requirements.minimum_holdout_trips} later test trips after purging. Legacy
              passenger-target samples are archived and never mixed into this dataset.
            </p>
            <p>
              Still needed: at least{' '}
              {Math.max(0, health.requirements.minimum_observations - health.verified_arrivals)}{' '}
              verified terminal observations and{' '}
              {Math.max(0, health.requirements.minimum_completed_trips - health.completed_trips)}{' '}
              completed trips. Minimum counts do not guarantee accuracy.
            </p>
            <h3>Collection blockers</h3>
            <p>
              {health.legacy_buses} legacy buses and {health.legacy_trips} legacy schedules need
              terminal review.
            </p>
            {health.active_trips.map((t) => (
              <article key={t.trip_id}>
                <strong>{t.bus}</strong>
                <p>
                  {t.demo_data
                    ? 'Demo/test GPS is excluded from real training.'
                    : t.terminal_review_required
                      ? 'Registered destination review is required.'
                      : !t.operator_authorized
                        ? 'Assign an active Employee before starting location sharing.'
                        : `GPS: ${locationAge(t.gps_updated_at ?? undefined)}; accuracy ${t.gps_accuracy_m ?? 'unknown'} m.`}
                </p>
                <p>
                  {t.collection
                    ? `Last collection: ${locationAge(t.collection.checked_at)}; ${t.collection.status.replaceAll('_', ' ')}.`
                    : 'No terminal collection check yet. The assigned operator must start precise GPS sharing.'}
                </p>
              </article>
            ))}
            {Object.entries(health.rejection_reasons).map(([reason, count]) => (
              <p key={reason}>
                {count} · {reason.replaceAll('_', ' ')}
              </p>
            ))}
            <p className="form-help">
              Terminal arrival needs accurate consecutive fixes within 50 m, spanning 30 seconds,
              and a stopped bus. Employee confirmation requires the same GPS evidence and an audit
              reason. The operator’s browser must remain active; no passenger session is involved.
            </p>
          </>
        )}
      </div>
    </section>
  )
}
