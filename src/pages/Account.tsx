import { Link } from 'react-router-dom'
import { useAuth } from '../features/auth/AuthProvider'
export function Account() {
  const { profile, user } = useAuth()
  return (
    <div className="container page-space">
      <h1>My profile</h1>
      <section className="card">
        <h2>
          {profile?.first_name} {profile?.last_name}
        </h2>
        <p>{user?.email}</p>
        <p>Account role: {profile?.role}</p>
        <p>
          You can view terminals, schedules and expected arrivals without signing in. A role change
          keeps your existing account and credentials.
        </p>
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
      </section>
    </div>
  )
}
