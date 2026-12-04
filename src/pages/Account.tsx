import { Link } from 'react-router-dom'
import { Mail, UserRound } from 'lucide-react'
import { useAuth } from '../features/auth/AuthProvider'
export function Account() {
  const { profile, user } = useAuth()
  return (
    <div className="container page-space account-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">YOUR ACCOUNT</span>
          <h1>My profile</h1>
          <p>Your account details and access.</p>
        </div>
      </div>
      <section className="card account-profile-card" aria-label="Profile details">
        <div className="account-profile-summary">
          <span className="account-profile-avatar">
            <UserRound size={28} aria-hidden="true" />
          </span>
          <div className="account-profile-identity">
            <h2>
              {profile?.first_name} {profile?.last_name}
            </h2>
            <p className="account-profile-email">
              <Mail size={16} aria-hidden="true" />
              <span>{user?.email}</span>
            </p>
          </div>
        </div>
        <div className="account-profile-access">
          <p className="account-role">
            Account role: <strong>{profile?.role}</strong>
          </p>
          <p>
            You can view terminals, schedules and expected arrivals. Your role determines which
            staff dashboard you can access.
          </p>
        </div>
        <div className="account-profile-actions">
          {profile?.role === 'employee' && (
            <Link className="button button-primary" to="/employee">
              Open Employee Dashboard
            </Link>
          )}
          {profile?.role === 'admin' && (
            <Link className="button button-primary" to="/admin">
              Open Admin Dashboard
            </Link>
          )}
        </div>
      </section>
    </div>
  )
}
