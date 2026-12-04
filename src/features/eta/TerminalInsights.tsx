import { useEffect, useState } from 'react'
import { useData } from '../../hooks/useData'
import { requireClient, rpc } from '../../lib/supabase/client'
import { Loading, Notice } from '../../components/ui'
import { errorMessage, date, time } from '../../lib/utils'

interface Forecast {
  target: string
  status: string
  count: number | null
  reason?: string
  model_version?: string
  model_mae?: number
  baseline_mae?: number
}
interface Insights {
  status: string
  reason?: string
  at: string
  recorded_hours: number
  complete_days: number
  predictions: Forecast[]
  requirements: { complete_days: number; training_days: number; holdout_days: number }
}
function localHour(stamp: number) {
  return new Date(stamp + 8 * 3600000).toISOString().slice(0, 13) + ':00'
}
function isoHour(value: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:00$/.test(value))
    throw new Error('Select a whole hour in Philippine time.')
  return new Date(value + ':00+08:00').toISOString()
}
export function TerminalInsights() {
  const { feed } = useData()
  const terminals = feed.terminals.filter((t) => t.status === 'active' && !t.archived_at)
  const [terminal, setTerminal] = useState(''),
    [forecastAt, setForecastAt] = useState(() =>
      localHour(Math.ceil(Date.now() / 3600000) * 3600000),
    )
  const [hour, setHour] = useState(() =>
    localHour(Math.floor(Date.now() / 3600000) * 3600000 - 3600000),
  )
  const [boardings, setBoardings] = useState(''),
    [attested, setAttested] = useState(false)
  const [result, setResult] = useState<Insights>(),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false)
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [tick, setTick] = useState(0)
  useEffect(() => {
    setResult(undefined)
    if (!terminal) return
    let disposed = false
    setLoading(true)
    setError('')
    void (async () => {
      const at = isoHour(forecastAt)
      const { data, error } = await requireClient().functions.invoke<Insights>(
        'terminal-insights',
        { body: { terminal_id: terminal, at }, signal: AbortSignal.timeout(20000) },
      )
      if (error || !data?.predictions)
        throw new Error(
          'Terminal insights unavailable. Check your staff session and backend deployment.',
        )
      if (!disposed) setResult(data)
    })()
      .catch((e) => {
        if (!disposed) setError(errorMessage(e))
      })
      .finally(() => {
        if (!disposed) setLoading(false)
      })
    return () => {
      disposed = true
    }
  }, [terminal, forecastAt, tick])
  return (
    <section className="card eta-admin-panel" aria-label="Terminal insights">
      <div className="eta-admin-content">
        <h2>Terminal insights</h2>
        <p>
          Forecast passenger boardings and terminal arrival load using evaluated real observations.
        </p>
        <div className="insights-controls">
          <label className="field">
            <span>Insight terminal</span>
            <select
              value={terminal}
              onChange={(e) => {
                setTerminal(e.target.value)
                setMessage('')
              }}
            >
              <option value="">Select a terminal</option>
              {terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Forecast hour (PHT)</span>
            <input
              type="datetime-local"
              step="3600"
              value={forecastAt}
              onChange={(e) => setForecastAt(e.target.value)}
            />
          </label>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {message && <Notice tone="success">{message}</Notice>}
        {loading && <Loading />}
        {result && (
          <>
            <p>
              Forecast period: {date(result.at)}, {time(result.at)} PHT, for one hour.
            </p>
            {result.reason && <Notice>{result.reason}</Notice>}
            <div className="terminal-cards">
              {result.predictions.map((p) => (
                <article className="card" key={p.target}>
                  <h3>
                    {p.target === 'boardings'
                      ? 'Passenger demand forecast'
                      : 'Terminal congestion outlook'}
                  </h3>
                  {p.status === 'ai' && p.count != null ? (
                    <>
                      <strong>
                        {p.count}{' '}
                        {p.target === 'boardings'
                          ? 'predicted boardings'
                          : 'predicted bus arrivals'}{' '}
                        in this hour
                      </strong>
                      <p>
                        AI model: {p.model_version}. Test MAE {p.model_mae?.toFixed(2)}; historical
                        baseline MAE {p.baseline_mae?.toFixed(2)}.
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>
                        {p.status === 'untrained' ? 'Not trained yet' : 'Forecast unavailable'}
                      </strong>
                      <p>{p.reason}</p>
                    </>
                  )}
                  <p className="form-help">
                    {p.target === 'boardings'
                      ? 'Estimates observed boardings, not unmet passenger demand or available seats.'
                      : 'Arrival load only. It does not measure queue length, road traffic or terminal capacity.'}
                  </p>
                </article>
              ))}
            </div>
            <p>
              Recorded hours: {result.recorded_hours}. Complete observed days:{' '}
              {result.complete_days} / {result.requirements.complete_days} required per terminal. At
              least {result.requirements.training_days} training days and{' '}
              {result.requirements.holdout_days} later test days are evaluated. Missing hours are
              never filled with zero.
            </p>
          </>
        )}
        {terminal && (
          <details className="insight-collection">
            <summary>Record actual hourly terminal counts</summary>
            <p>
              Use real field observations only. The entire hour must be covered, including all
              services. Do not enter simulated trips, estimated passenger counts or incomplete
              hours.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault()
                setBusy(true)
                setError('')
                setMessage('')
                try {
                  const recorded = await rpc<{ verified_bus_arrivals: number }>(
                    'record_terminal_hour',
                    {
                      p_terminal: terminal,
                      p_hour: isoHour(hour),
                      p_boardings: Number(boardings),
                      p_confirm_real: attested,
                    },
                  )
                  setMessage(
                    `Actual counts saved. ${recorded.verified_bus_arrivals} GPS-verified non-demo bus arrivals were found in this hour.`,
                  )
                  setAttested(false)
                  setBoardings('')
                  setTick((t) => t + 1)
                } catch (e) {
                  setError(errorMessage(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              <div className="insights-controls">
                <label className="field">
                  <span>Observation hour (PHT)</span>
                  <input
                    type="datetime-local"
                    step="3600"
                    value={hour}
                    onChange={(e) => setHour(e.target.value)}
                    required
                  />
                </label>
                <label className="field">
                  <span>Actual passenger boardings</span>
                  <input
                    type="number"
                    min="0"
                    max="100000"
                    step="1"
                    value={boardings}
                    onChange={(e) => setBoardings(e.target.value)}
                    required
                  />
                </label>
              </div>
              <p className="form-help">
                Bus arrivals are calculated from verified terminal arrivals; they cannot be entered
                manually. Counts contain no passenger names or contact details. Corrections update
                the same terminal hour and its revision.
              </p>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={attested}
                  onChange={(e) => setAttested(e.target.checked)}
                  required
                />{' '}
                I confirm these are real field counts and the whole hour is completely recorded.
              </label>
              <button className="button button-primary" disabled={busy || !attested} type="submit">
                {busy ? 'Saving counts…' : 'Save actual counts'}
              </button>
            </form>
          </details>
        )}
      </div>
    </section>
  )
}
