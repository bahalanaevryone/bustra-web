import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, BellOff } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { rpc } from '../../lib/supabase/client'
import { errorMessage } from '../../lib/utils'

interface AlertSubscription {
  trip_id: string
  enabled: boolean
  events: { kind: string; state: string; sent_at: string | null; failure_code: string | null }[]
}
export function TripEmailAlerts({ tripId }: { tripId: string }) {
  const { user } = useAuth()
  const [subscription, setSubscription] = useState<AlertSubscription | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let cancelled = false
    setSubscription(null)
    setReady(false)
    setError('')
    setLoading(!!user)
    if (!user) return
    async function load() {
      try {
        const [rows, delivery] = await Promise.all([
          rpc<AlertSubscription[]>('my_trip_alerts'),
          rpc<{ ready: boolean }>('trip_alert_delivery_status'),
        ])
        if (!cancelled) {
          setReady(delivery.ready)
          setSubscription(rows.find((r) => r.trip_id === tripId) ?? null)
          setError('')
        }
      } catch (e) {
        if (!cancelled) setError(errorMessage(e))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, 30000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [user?.id, tripId])
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      const result = await rpc<{ enabled: boolean }>('set_trip_alert', {
        p_trip: tripId,
        p_enabled: !subscription?.enabled,
      })
      setSubscription({
        trip_id: tripId,
        enabled: result.enabled,
        events: subscription?.events ?? [],
      })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="trip-email-alerts">
      <strong>
        <Bell size={16} aria-hidden="true" /> Email updates
      </strong>
      <p>
        About 10 minutes away, verified arrival, delay and cancellation. One email per event for
        this trip.
      </p>
      {!user ? (
        <Link to="/login">Sign in with a verified email to follow this trip</Link>
      ) : (
        <>
          <p>
            Send to your account email: <strong>{user.email}</strong>. Alerts continue when you
            close this page. The driver must still share GPS.
          </p>
          <button
            type="button"
            className={`button ${subscription?.enabled ? 'button-secondary' : 'button-primary'}`}
            disabled={loading || busy || (!ready && !subscription?.enabled)}
            onClick={() => void toggle()}
          >
            {subscription?.enabled ? <BellOff size={16} /> : <Bell size={16} />}
            {busy
              ? 'Saving…'
              : loading
                ? 'Checking alerts…'
                : subscription?.enabled
                  ? 'Turn off email updates'
                  : 'Turn on email updates'}
          </button>
          {subscription?.enabled && <p role="status">Email updates are on for this trip.</p>}
          {!loading && !ready && (
            <p role="status">Email delivery is temporarily unavailable. Please try again later.</p>
          )}
          {subscription?.events.map((event) => (
            <p key={event.kind} className="form-help">
              {event.kind}:{' '}
              {event.state === 'sent'
                ? 'Accepted by email provider'
                : event.state === 'failed'
                  ? 'Delivery failed; contact support.'
                  : event.state === 'skipped'
                    ? 'No longer current; not sent'
                    : 'Queued for delivery'}
            </p>
          ))}
        </>
      )}
      {error && <p role="alert">Could not update email alerts: {error}</p>}
      <p className="form-help">
        GPS and route checks must pass for near-arrival alerts. Times are estimates. Email delivery
        and Gmail category depend on your provider; check Spam if needed.
      </p>
    </div>
  )
}
