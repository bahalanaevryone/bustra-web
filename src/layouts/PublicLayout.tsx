import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { Menu, X, MapPin, LogOut } from 'lucide-react'
import { Brand, Notice } from '../components/ui'
import { useAuth } from '../features/auth/AuthProvider'
import { errorMessage } from '../lib/utils'
import { FloatingArrival } from '../features/eta/FloatingArrival'

export function PublicLayout() {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const { user, logout } = useAuth()
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <div className="utility-bar">
        <div className="container">
          <span>
            <MapPin size={13} /> Mamburao, Occidental Mindoro
          </span>
          <span>Your journey, connected.</span>
        </div>
      </div>
      <header className="site-header">
        <div className="container header-inner">
          <Brand />
          <button
            className="icon-button menu-toggle"
            aria-label={open ? 'Close navigation' : 'Open navigation'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
          <nav
            className={open ? 'public-nav open' : 'public-nav'}
            aria-label="Main navigation"
            onClick={() => setOpen(false)}
          >
            <NavLink to="/" end>
              Home
            </NavLink>
            <NavLink to="/map">Live Map</NavLink>
            <NavLink to="/terminals">Terminals</NavLink>
            <NavLink to="/schedules">Bus Schedules</NavLink>
            <NavLink to="/about">About</NavLink>
            <div className="nav-auth">
              {user ? (
                <>
                  <Link to="/account" className="button button-primary">
                    Profile
                  </Link>
                  <button
                    className="icon-button"
                    aria-label="Log out"
                    onClick={() => {
                      void logout().catch((e) => setError(errorMessage(e)))
                    }}
                  >
                    <LogOut size={19} />
                  </button>
                </>
              ) : (
                <>
                  <Link to="/login" className="button button-outline">
                    Log in
                  </Link>
                  <Link to="/register" className="button button-primary">
                    Sign up
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      </header>
      {error && (
        <div className="container">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <main id="main">
        <Outlet />
      </main>
      <FloatingArrival />
      <footer className="site-footer">
        <div className="container footer-top">
          <div>
            <Brand light />
            <p>
              Less waiting. More knowing.
              <br />
              Bus tracking, terminal schedules and expected arrivals.
            </p>
          </div>
          <div className="footer-links">
            <Link to="/map">Live map</Link>
            <Link to="/schedules">Schedules</Link>
            <Link to="/about">About BUSTRA</Link>
            <Link to="/login">Staff sign in</Link>
          </div>
          <div className="footer-location">
            <MapPin size={18} />
            <div>
              Mamburao, Occidental Mindoro<p>Built for a more connected journey.</p>
            </div>
          </div>
        </div>
        <div className="container footer-bottom">
          <span>© {new Date().getFullYear()} BUSTRA. A BSIT capstone project.</span>
          <span>Arrival estimates depend on fresh GPS and valid road data.</span>
        </div>
      </footer>
    </>
  )
}
