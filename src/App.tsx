import { Route, Routes, Link, useNavigate } from 'react-router-dom'
import { useEffect, useRef } from 'react'
import { useAuth } from './features/auth/AuthProvider'
import { PublicLayout } from './layouts/PublicLayout'
import { Home } from './pages/Home'
import { MapPage } from './pages/MapPage'
import { Schedules } from './pages/Schedules'
import { About } from './pages/About'
import { AuthPage } from './pages/AuthPage'
import { Account } from './pages/Account'
import { Protected } from './features/auth/Protected'
import { Dashboard } from './pages/Dashboard'
import { Terminals } from './pages/Terminals'
import { EmailConfirmation } from './features/auth/EmailConfirmation'
import { VerifyEmail } from './features/auth/VerifyEmail'
import { UnsubscribeTripEmail } from './features/eta/UnsubscribeTripEmail'
export function App() {
  const { profile } = useAuth(),
    navigate = useNavigate(),
    previous = useRef<{ id: string; role: string } | undefined>(undefined)
  useEffect(() => {
    if (!profile) return
    const last = previous.current
    previous.current = { id: profile.id, role: profile.role }
    if (last?.id === profile.id && last.role !== profile.role)
      navigate(
        profile.role === 'admin'
          ? '/admin'
          : profile.role === 'employee'
            ? '/employee'
            : '/account',
        { replace: true },
      )
  }, [profile?.id, profile?.role, navigate])
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<Home />} />
        <Route path="map" element={<MapPage />} />
        <Route path="schedules" element={<Schedules />} />
        <Route path="terminals" element={<Terminals />} />
        <Route path="about" element={<About />} />
        <Route
          path="account"
          element={
            <Protected>
              <Account />
            </Protected>
          }
        />
        <Route
          path="*"
          element={
            <div className="container page-space">
              <h1>We couldn’t find that stop.</h1>
              <p>This page may have moved.</p>
              <Link className="button button-primary" to="/">
                Return home
              </Link>
            </div>
          }
        />
      </Route>
      <Route path="login" element={<AuthPage key="login" mode="login" />} />
      <Route path="auth/confirm" element={<EmailConfirmation />} />
      <Route path="verify-email" element={<VerifyEmail />} />
      <Route path="email-updates" element={<UnsubscribeTripEmail />} />
      <Route path="register" element={<AuthPage key="register" mode="register" />} />
      <Route path="reset-password" element={<AuthPage key="reset" mode="reset" />} />
      <Route path="update-password" element={<AuthPage key="update" mode="update-password" />} />
      <Route
        path="employee"
        element={
          <Protected roles={['employee']}>
            <Dashboard kind="employee" />
          </Protected>
        }
      />
      <Route
        path="admin"
        element={
          <Protected roles={['admin']}>
            <Dashboard kind="admin" />
          </Protected>
        }
      />
    </Routes>
  )
}
