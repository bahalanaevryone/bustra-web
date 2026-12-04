import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Mail, LockKeyhole, UserRound, MapPin } from 'lucide-react'
import { Brand, Loading, Notice } from '../components/ui'
import { requireClient } from '../lib/supabase/client'
import { errorMessage, registrationSchema, safeReturn } from '../lib/utils'
import { useAuth } from '../features/auth/AuthProvider'
import { BusIllustration } from '../components/BusIllustration'
import { appUrl } from '../lib/urls'
import { ZodError } from 'zod'
import {
  confirmationMessage,
  emailSchema,
  passwordRules,
  passwordSchema,
  passwordStrength,
} from '../features/auth/security'
export function AuthPage({ mode }: { mode: 'login' | 'register' | 'reset' | 'update-password' }) {
  const register = mode === 'register'
  const reset = mode === 'reset'
  const update = mode === 'update-password'
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const registrationSubmitted = mode === 'login' && params.get('registered') === '1'
  const intended = safeReturn(params.get('returnTo'))
  const { user, profile, error: accountError } = useAuth()
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [credentialsRejected, setCredentialsRejected] = useState(false)
  const [email, setEmail] = useState(() => {
    const checked = emailSchema.safeParse(location.state?.email)
    return checked.success ? checked.data : ''
  })
  const [message, setMessage] = useState('')
  const [password, setPassword] = useState('')
  const cooldownKey = reset ? 'bustra-recovery-cooldown' : 'bustra-confirmation-cooldown'
  const [cooldownUntil, setCooldownUntil] = useState(() =>
    Number(sessionStorage.getItem(cooldownKey) || 0),
  )
  const [recoveryState, setRecoveryState] = useState<'checking' | 'ready' | 'invalid' | 'complete'>(
    'checking',
  )
  const recoveryCheck = useRef<Promise<boolean> | null>(null)
  useEffect(() => {
    if (!update) return
    let disposed = false
    if (!recoveryCheck.current)
      recoveryCheck.current = (async () => {
        const fragment = new URLSearchParams(window.location.hash.slice(1))
        if (
          params.has('error') ||
          params.has('error_code') ||
          fragment.has('error') ||
          fragment.has('error_code')
        )
          return false
        const client = requireClient()
        await client.auth.getSession()
        const { data, error } = await client.auth.getUser()
        return !error && !!data.user?.email_confirmed_at
      })().catch(() => false)
    void recoveryCheck.current.then((valid) => {
      if (!disposed) setRecoveryState(valid ? 'ready' : 'invalid')
    })
    return () => {
      disposed = true
    }
  }, [update, params])
  const [now, setNow] = useState(Date.now())
  const cooldown = Math.max(0, Math.ceil((cooldownUntil - now) / 1000))
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  function startCooldown() {
    const until = Date.now() + 60000
    setCooldownUntil(until)
    setNow(Date.now())
    sessionStorage.setItem(cooldownKey, String(until))
  }
  useEffect(() => {
    if (mode === 'login' && user && profile && params.get('registered') !== '1')
      navigate(
        profile.role === 'admin'
          ? '/admin'
          : profile.role === 'employee'
            ? '/employee'
            : intended || '/',
        { replace: true },
      )
  }, [user, profile, navigate, mode, intended, params])
  async function submit(form: HTMLFormElement) {
    if (reset && cooldown > 0) return
    setBusy(true)
    setError('')
    setCredentialsRejected(false)
    setMessage('')
    try {
      const client = requireClient()
      const values = Object.fromEntries(new FormData(form).entries()) as Record<string, string>
      if (register) {
        const checked = registrationSchema.safeParse(values)
        if (!checked.success) throw new Error(checked.error.issues[0].message)
        const { first_name, last_name, email, password } = checked.data
        const { error } = await client.auth.signUp({
          email,
          password,
          options: {
            data: { first_name, last_name },
            emailRedirectTo: appUrl('/auth/confirm?flow=login'),
          },
        })
        if (error && !['user_already_exists', 'email_exists'].includes(error.code ?? '')) {
          if (error.status === 429) throw new Error('Too many requests. Wait before trying again.')
          throw new Error(
            'Registration could not be submitted. Please try again later. If you already registered, sign in or resend confirmation.',
          )
        }
        await client.auth.signOut({ scope: 'local' })
        startCooldown()
        navigate(
          `/login?registered=1${intended ? `&returnTo=${encodeURIComponent(intended)}` : ''}`,
          { replace: true, state: { email } },
        )
      } else if (reset) {
        const email = emailSchema.parse(values.email)
        startCooldown()
        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: appUrl('/update-password'),
        })
        if (error)
          throw new Error(
            error.status === 429
              ? 'Too many reset requests. Wait before requesting another link.'
              : 'The password-reset request could not be completed. Please try again after the cooldown.',
          )
        setMessage(
          'Reset request accepted. If this address has an account, check Inbox and Spam/Junk for the reset email. Use the newest link.',
        )
      } else if (update) {
        if (recoveryState !== 'ready')
          throw new Error('Open a valid reset link before choosing a new password.')
        passwordSchema.parse(values.password)
        if (values.password !== values.confirm) throw new Error('Passwords do not match.')
        const { error } = await client.auth.updateUser({ password: values.password })
        if (error) {
          if (
            error.status === 401 ||
            ['session_not_found', 'refresh_token_not_found'].includes(error.code ?? '')
          ) {
            setRecoveryState('invalid')
            throw new Error('Your reset session has expired. Request a new password reset email.')
          }
          throw error
        }
        await client.auth.signOut()
        setRecoveryState('complete')
        setMessage('Password updated. You can now sign in with your new password.')
      } else {
        const email = emailSchema.parse(values.email)
        const { data, error } = await client.auth.signInWithPassword({
          email,
          password: values.password,
        })
        if (error) {
          if (error.code === 'email_not_confirmed') {
            navigate('/verify-email', { state: { email, returnTo: intended }, replace: true })
            return
          }
          if (error.code === 'invalid_credentials') setCredentialsRejected(true)
          throw new Error(
            error.status === 429
              ? 'Too many sign-in attempts. Please wait and try again.'
              : 'Unable to sign in. Check your email and password.',
          )
        }
        if (!data.user?.email_confirmed_at) {
          await client.auth.signOut({ scope: 'local' })
          navigate('/verify-email', { state: { email, returnTo: intended }, replace: true })
          return
        }
      }
    } catch (e) {
      setError(e instanceof ZodError ? e.issues[0].message : errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="auth-layout">
      <aside className="auth-aside">
        <Brand light />
        <div>
          <span className="eyebrow">YOUR JOURNEY, CONNECTED.</span>
          <h1>
            A little less waiting.
            <br />A lot more peace of mind.
          </h1>
          <p>
            Your bus, your terminal, and your next arrival.
            <br />
            All in one place.
          </p>
          <BusIllustration />
        </div>
        <span className="auth-location">
          <MapPin size={16} /> Mamburao, Occidental Mindoro
        </span>
      </aside>
      <div className="auth-main">
        <Link className="auth-back" to="/">
          Back to BUSTRA
        </Link>
        <div className="auth-form-wrap">
          <div className="auth-mobile-brand">
            <Brand />
          </div>
          <span className="eyebrow">
            {register
              ? 'START YOUR JOURNEY'
              : reset || update
                ? 'ACCOUNT RECOVERY'
                : 'WELCOME BACK'}
          </span>
          <h1>
            {register
              ? 'Create an account'
              : reset
                ? 'Forgot your password?'
                : update
                  ? 'Choose a new password'
                  : 'Sign in to BUSTRA'}
          </h1>
          <p className="auth-intro">
            {register
              ? 'Your next ride starts with a simple sign up.'
              : reset
                ? 'We’ll send you a link to reset it.'
                : update
                  ? 'Choose a strong password or passphrase.'
                  : 'Good to see you. Let’s get you on your way.'}
          </p>
          {(error || accountError) && (
            <Notice tone="error">
              {error || accountError}
              {mode === 'login' && credentialsRejected && (
                <>
                  <p>
                    If this email already has an account, registering again does not change its
                    password.
                  </p>
                  <Link to="/reset-password" state={{ email }}>
                    Reset password to regain access
                  </Link>
                </>
              )}
            </Notice>
          )}
          {params.get('confirmed') === '1' && (
            <Notice tone="success">Email confirmed. Sign in to continue.</Notice>
          )}
          {registrationSubmitted && (
            <Notice>
              {confirmationMessage}
              <p>
                <Link to="/reset-password" state={{ email }}>
                  Forgot your existing password?
                </Link>
              </p>
            </Notice>
          )}
          {message && <Notice tone="success">{message}</Notice>}
          {update && recoveryState === 'checking' && <Loading />}
          {update && recoveryState === 'invalid' && (
            <Notice tone="error">
              This password-reset link is invalid or has expired. Open the newest reset email, or{' '}
              <Link to="/reset-password">request a new reset link</Link>. Check Spam/Junk as well as
              Inbox.
            </Notice>
          )}
          {(!update || recoveryState === 'ready') && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void submit(e.currentTarget)
              }}
            >
              {register && (
                <div className="form-two-col">
                  <label className="field">
                    <span>First name</span>
                    <div className="input-icon">
                      <UserRound size={17} />
                      <input
                        name="first_name"
                        autoComplete="given-name"
                        placeholder="First name"
                        required
                        maxLength={80}
                      />
                    </div>
                  </label>
                  <label className="field">
                    <span>Last name</span>
                    <div className="input-icon">
                      <UserRound size={17} />
                      <input
                        name="last_name"
                        autoComplete="family-name"
                        placeholder="Last name"
                        required
                        maxLength={80}
                      />
                    </div>
                  </label>
                </div>
              )}
              {!update && (
                <label className="field">
                  <span>Email address</span>
                  <div className="input-icon">
                    <Mail size={18} />
                    <input
                      name="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      type="text"
                      inputMode="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      required
                    />
                  </div>
                </label>
              )}
              {!reset && (
                <label className="field">
                  <span>Password</span>
                  <div className="input-icon">
                    <LockKeyhole size={18} />
                    <input
                      name="password"
                      type={visible ? 'text' : 'password'}
                      autoComplete={register || update ? 'new-password' : 'current-password'}
                      placeholder={
                        register || update ? 'At least 12 characters' : 'Enter your password'
                      }
                      minLength={register || update ? 12 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      maxLength={128}
                      required
                    />
                    <button
                      type="button"
                      aria-label={visible ? 'Hide password' : 'Show password'}
                      onClick={() => setVisible(!visible)}
                    >
                      {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </label>
              )}
              {(register || update) && (
                <label className="field">
                  <span>Confirm password</span>
                  <div className="input-icon">
                    <LockKeyhole size={18} />
                    <input
                      name="confirm"
                      type={visible ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      required
                    />
                  </div>
                </label>
              )}
              {(register || update) && (
                <div className="password-guidance">
                  <p className="form-help">{passwordRules}</p>
                  <meter
                    min={0}
                    max={3}
                    value={passwordStrength(password).score}
                    aria-label="Password strength"
                  />
                  <small>{passwordStrength(password).label}</small>
                </div>
              )}
              {mode === 'login' && (
                <div className="forgot-line">
                  <Link to="/reset-password" state={{ email }}>
                    Forgot password?
                  </Link>
                </div>
              )}
              {register && (
                <p className="form-help">
                  All new accounts are passenger accounts. Staff access is assigned by the
                  administrator.
                  <br />
                  After registering, enter your login details. Any required email verification is
                  shown in the next step.
                </p>
              )}
              {reset && (
                <p className="form-help">
                  Already confirmed your email? Use this form rather than Resend Confirmation. If
                  the email is in Spam/Junk, select “Not spam”. Only the newest reset link should be
                  used.
                </p>
              )}
              <button
                className="button button-primary full-width"
                type="submit"
                disabled={busy || (reset && cooldown > 0)}
              >
                {busy
                  ? 'Please wait…'
                  : register
                    ? 'Register'
                    : reset
                      ? cooldown > 0
                        ? `Request another link in ${cooldown}s`
                        : 'Send reset link'
                      : update
                        ? 'Update password'
                        : 'Sign in'}
              </button>
            </form>
          )}
          <p className="auth-switch">
            {register
              ? 'Already have an account?'
              : reset || update
                ? 'Ready to continue?'
                : 'New to BUSTRA?'}{' '}
            <Link
              to={
                register || reset || update
                  ? `/login${intended ? `?returnTo=${encodeURIComponent(intended)}` : ''}`
                  : `/register${intended ? `?returnTo=${encodeURIComponent(intended)}` : ''}`
              }
            >
              {register || reset || update ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
          <div className="auth-divider" />
          <p className="auth-public-note">
            Just looking around? <Link to="/map">Explore the map without an account.</Link>
          </p>
        </div>
        <span className="auth-copyright">
          © {new Date().getFullYear()} BUSTRA · Your journey, connected.
        </span>
      </div>
    </div>
  )
}
