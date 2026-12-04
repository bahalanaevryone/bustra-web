import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Brand, Notice } from '../../components/ui'

export function UnsubscribeTripEmail() {
  const [link] = useState(() => {
    const values = new URLSearchParams(window.location.hash.slice(1))
    return { id: values.get('id') ?? '', token: values.get('token') ?? '' }
  })
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const valid = [link.id, link.token].every((value) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),
  )
  useEffect(() => {
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    )
  }, [])
  async function stop() {
    setBusy(true)
    setError('')
    try {
      const result = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/trip-alerts?action=unsubscribe`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(link),
          signal: AbortSignal.timeout(15000),
          referrerPolicy: 'no-referrer',
        },
      )
      if (!result.ok) throw new Error('Unsubscribe is temporarily unavailable. Please try again.')
      const body = await result.json()
      if (body.stopped !== true)
        throw new Error(
          'This link has expired or was already used. You can also manage alerts in the BUSTRA chat.',
        )
      setDone(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to turn off updates. Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="container page-space" style={{ maxWidth: 600 }}>
      <Brand />
      <section className="card" style={{ padding: 28, marginTop: 28 }}>
        <h1>Email updates</h1>
        {done ? (
          <Notice tone="success">Email updates are now off for this trip.</Notice>
        ) : !valid ? (
          <Notice tone="error">
            This unsubscribe link is invalid. Open the link from your trip email, or manage updates
            in the BUSTRA chat.
          </Notice>
        ) : (
          <>
            <p>
              Turn off email updates for this trip? Your other followed trips will keep their
              current settings.
            </p>
            <button
              className="button button-primary"
              type="button"
              disabled={busy}
              onClick={() => void stop()}
            >
              {busy ? 'Turning off…' : 'Turn off trip emails'}
            </button>
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <p>
          <Link to="/map">Return to BUSTRA</Link>
        </p>
      </section>
    </main>
  )
}
