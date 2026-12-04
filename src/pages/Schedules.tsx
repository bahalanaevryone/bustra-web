import { TerminalBoard } from '../features/terminals/TerminalBoard'
import { ConnectionNotice } from './Home'
export function Schedules() {
  return (
    <div className="container page-space">
      <div className="page-heading">
        <div>
          <span className="eyebrow">PLAN YOUR JOURNEY</span>
          <h1>Bus schedules</h1>
          <p>Find arriving and departing buses by registered terminal.</p>
        </div>
      </div>
      <ConnectionNotice />
      <TerminalBoard />
    </div>
  )
}
