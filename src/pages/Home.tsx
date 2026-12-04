import { Link } from 'react-router-dom'
import { MapPin, CalendarDays } from 'lucide-react'
import { useData } from '../hooks/useData'
import { BusMap } from '../features/map/BusMap'
import { TerminalBoard } from '../features/terminals/TerminalBoard'
import { Notice } from '../components/ui'
import { BusIllustration } from '../components/BusIllustration'
export function ConnectionNotice() {
  const { error, refresh } = useData()
  return error ? (
    <Notice tone="error">
      {error}{' '}
      <button className="text-button" onClick={() => void refresh()}>
        Retry connection
      </button>
    </Notice>
  ) : null
}
export function Home() {
  const { feed } = useData()
  return (
    <>
      <section className="hero">
        <div className="container hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">YOUR JOURNEY, CONNECTED</span>
            <h1>
              When will your bus
              <br />
              <em>arrive at the terminal?</em>
            </h1>
            <p>
              Check registered terminals, bus schedules and the latest arrival estimates. No login
              needed.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" to="/terminals">
                <MapPin size={18} />
                View terminals
              </Link>
              <Link className="button button-white" to="/schedules">
                <CalendarDays size={18} />
                Bus schedules
              </Link>
            </div>
          </div>
          <div className="hero-art">
            <BusIllustration />
          </div>
        </div>
      </section>
      <div className="container page-space">
        <ConnectionNotice />
        <TerminalBoard compact />
        <section className="card map-card">
          <div className="card-heading">
            <h2>Live bus map</h2>
            <Link to="/map" className="text-link">
              Open full map
            </Link>
          </div>
          <BusMap feed={feed} />
        </section>
      </div>
    </>
  )
}
