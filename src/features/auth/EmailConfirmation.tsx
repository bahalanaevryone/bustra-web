import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { requireClient } from '../../lib/supabase/client'
import { Loading, Notice } from '../../components/ui'

export function EmailConfirmation() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const attempt = useRef<Promise<void> | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let disposed = false
    if (!attempt.current)
      attempt.current = (async () => {
        const client = requireClient()
        const fragment = new URLSearchParams(location.hash.slice(1))
        if (params.has('error') || fragment.has('error')) throw new Error('Invalid link')
        if (params.get('code')) {
          const { error } = await client.auth.exchangeCodeForSession(params.get('code')!)
          if (error) throw error
        }
        // getSession awaits the client's URL-token processing; getUser verifies with Auth.
        await client.auth.getSession()
        const { data, error } = await client.auth.getUser()
        if (error || !data.user?.email_confirmed_at) throw new Error('Email confirmation required')
        const signedOut = await client.auth.signOut({ scope: 'local' })
        if (signedOut.error) throw signedOut.error
      })()
    void attempt.current
      .then(() => {
        if (!disposed) navigate('/login?confirmed=1', { replace: true })
      })
      .catch(() => {
        if (!disposed) {
          setFailed(true)
          history.replaceState(null, '', location.pathname)
        }
      })
    return () => {
      disposed = true
    }
  }, [navigate, params])
  return (
    <div className="container page-space confirmation-page">
      <h1>Confirm your email</h1>
      {failed ? (
        <>
          <Notice tone="error">
            This confirmation link is invalid or has expired. Request a new confirmation email and
            use the most recent link.
          </Notice>
          <Link className="button button-primary" to="/login?confirmation=required">
            Resend confirmation email
          </Link>
        </>
      ) : (
        <Loading />
      )}
    </div>
  )
}
