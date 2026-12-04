import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { MailCheck } from 'lucide-react'
import { Brand, Notice } from '../../components/ui'
import { requireClient } from '../../lib/supabase/client'
import { appUrl } from '../../lib/urls'
import { safeReturn } from '../../lib/utils'
import { emailSchema } from './security'
import { useAuth } from './AuthProvider'

export function VerifyEmail() {
  const location = useLocation(),
    navigate = useNavigate(),
    { user, profile } = useAuth()
  const checked = emailSchema.safeParse(location.state?.email)
  const email = checked.success ? checked.data : ''
  const intended = safeReturn(
    typeof location.state?.returnTo === 'string' ? location.state.returnTo : null,
  )
  const [until, setUntil] = useState(
    () => Number(sessionStorage.getItem('bustra-confirmation-cooldown')) || 0,
  )
  const [now, setNow] = useState(Date.now()),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('')
  const started = useRef(false),
    sending = useRef(false)
  const seconds = Math.max(0, Math.ceil((until - now) / 1000))
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (user?.email_confirmed_at && profile)
      navigate(
        profile.role === 'admin'
          ? '/admin'
          : profile.role === 'employee'
            ? '/employee'
            : intended || '/account',
        { replace: true },
      )
  }, [user, profile, intended, navigate])
  async function send() {
    if (!email || seconds > 0 || sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    setMessage('')
    const deadline = Date.now() + 60000
    sessionStorage.setItem('bustra-confirmation-cooldown', String(deadline))
    setUntil(deadline)
    setNow(Date.now())
    try {
      const result = await requireClient().auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: appUrl('/auth/confirm?flow=login') },
      })
      if (result.error)
        throw new Error(
          result.error.status === 429
            ? 'Too many verification requests. Wait before trying again.'
            : 'Unable to request verification right now. Try again after the cooldown.',
        )
      setMessage(
        'Verification request accepted. Open the newest BUSTRA verification email to finish signing in.',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification is unavailable right now.')
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  useEffect(() => {
    if (started.current || !email || user?.email_confirmed_at) return
    started.current = true
    if (seconds > 0)
      setMessage(
        'A verification email was recently requested. Use the latest email or wait before requesting another.',
      )
    else void send()
  }, [email])
  if (!email) return <Navigate to="/login" replace />
  return (
    <main className="container page-space verification-page">
      <Brand />
      <section className="card verification-card" aria-labelledby="verification-title">
        <span className="verification-icon">
          <MailCheck size={28} aria-hidden="true" />
        </span>
        <span className="eyebrow">FINISH SIGNING IN</span>
        <h1 id="verification-title">Verify your email</h1>
        <p>
          Open the confirmation link in your email. You will enter your account automatically after
          verification.
        </p>
        <p className="verification-address">{email}</p>
        {error && <Notice tone="error">{error}</Notice>}
        {message && <Notice>{message}</Notice>}
        <button
          type="button"
          className="button button-primary full-width"
          disabled={busy || seconds > 0}
          onClick={() => void send()}
        >
          {busy
            ? 'Requesting verification…'
            : seconds > 0
              ? `Send again in ${seconds}s`
              : 'Send verification email'}
        </button>
        <p className="form-help">
          Check your email for “Verify your BUSTRA email”. If it is not in Inbox, check Updates or
          Spam/Junk. Only the newest verification link can be used.
        </p>
        <p className="auth-switch">
          <Link to="/login">Use another account or sign in again</Link>
        </p>
      </section>
    </main>
  )
}
