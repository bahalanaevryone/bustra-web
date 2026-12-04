import { Link } from 'react-router-dom'
import { useData } from '../hooks/useData'
import { TerminalBoard } from '../features/terminals/TerminalBoard'
import { Empty } from '../components/ui'
import { ConnectionNotice } from './Home'
export function Terminals() {
  const { feed } = useData()
  return (
    <div className="container page-space">
      <div className="page-heading">
        <div>
          <span className="eyebrow">REGISTERED SERVICE LOCATIONS</span>
          <h1>Terminals</h1>
          <p>Browse arrival and departure information without an account.</p>
        </div>
      </div>
      <ConnectionNotice />
      <div className="terminal-cards">
        {feed.terminals.length ? (
          feed.terminals.map((t) => (
            <article className="card" key={t.id}>
              <h2>{t.name}</h2>
              <p>{t.address}</p>
              <p>{t.status === 'active' && !t.archived_at ? 'Active' : 'Inactive / archived'}</p>
              <small>
                {Number(t.latitude).toFixed(6)}, {Number(t.longitude).toFixed(6)}
              </small>
              <p>
                {feed.buses.filter((b) => b.home_terminal_id === t.id).length} home-terminal buses
              </p>
              <Link className="text-link" to="/map">
                View live tracking
              </Link>
            </article>
          ))
        ) : (
          <Empty title="No registered terminals">
            An Admin must confirm and register actual terminal locations.
          </Empty>
        )}
      </div>
      <TerminalBoard />
    </div>
  )
}
