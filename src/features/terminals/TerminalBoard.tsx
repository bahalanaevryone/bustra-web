import { useState } from 'react'
import { useData } from '../../hooks/useData'
import { useEta } from '../eta/useEta'
import { BusDetails } from '../buses/BusDetails'
import { Empty, Status } from '../../components/ui'
import { date, time, locationAge } from '../../lib/utils'
import type { Trip } from '../../types'
export function ExpectedArrival({ trip }: { trip: Trip }) {
  const eta = useEta(trip.id)
  if (trip.actual_arrival_at) return <span>Verified {time(trip.actual_arrival_at)} PHT</span>
  if (eta.result?.expected_arrival_at)
    return (
      <span>
        <strong>{time(eta.result.expected_arrival_at)} PHT</strong>
        <small>
          {eta.result.source === 'ai'
            ? 'AI-Predicted Arrival'
            : 'Approximate Arrival'}{' '}
          · {Math.ceil(eta.result.minutes!)} min
        </small>
      </span>
    )
  return (
    <span>
      {eta.loading ? 'Calculating…' : 'Unavailable'}
      <small>{eta.message}</small>
    </span>
  )
}
export function TerminalBoard({ compact = false }: { compact?: boolean }) {
  const { feed } = useData(),
    [terminal, setTerminal] = useState(''),
    [direction, setDirection] = useState<'arrivals' | 'departures'>('arrivals'),
    [query, setQuery] = useState(''),
    [day, setDay] = useState(''),
    [selected, setSelected] = useState<string>()
  const trips = feed.trips
    .filter(
      (t) =>
        (!terminal ||
          (direction === 'arrivals' ? t.destination_terminal_id : t.origin_terminal_id) ===
            terminal) &&
        (!day ||
          new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(
            new Date(
              direction === 'arrivals'
                ? (t.scheduled_arrival_at ?? t.departure_at)
                : t.departure_at,
            ),
          ) === day) &&
        `${feed.buses.find((b) => b.id === t.bus_id)?.plate_number} ${feed.routes.find((r) => r.id === t.route_id)?.route_name}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      (direction === 'arrivals'
        ? (a.scheduled_arrival_at ?? a.departure_at)
        : a.departure_at
      ).localeCompare(
        direction === 'arrivals' ? (b.scheduled_arrival_at ?? b.departure_at) : b.departure_at,
      ),
    )
    .slice(0, compact ? 6 : 100)
  return (
    <section className="card terminal-board" aria-label="Terminal arrival and departure board">
      <div className="card-heading">
        <h2>Terminal arrivals and departures</h2>
      </div>
      <div className="table-toolbar">
        <label className="field">
          <span>Select terminal</span>
          <select value={terminal} onChange={(e) => setTerminal(e.target.value)}>
            <option value="">All terminals</option>
            {feed.terminals.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.status === 'inactive' ? ' (inactive)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Show</span>
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as typeof direction)}
          >
            <option value="arrivals">Arriving buses</option>
            <option value="departures">Departing buses</option>
          </select>
        </label>
        <label className="field">
          <span>Search schedules</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Bus or route"
          />
        </label>
        {!compact && (
          <label className="field">
            <span>Date (Philippine time)</span>
            <input type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
        )}
      </div>
      {!feed.terminals.length && (
        <p className="panel-footnote">
          No terminals have been registered yet. Legacy schedules remain visible while Admin reviews
          their terminal assignments.
        </p>
      )}
      {trips.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Bus</th>
                <th>Origin → destination</th>
                <th>Departure</th>
                <th>Scheduled arrival</th>
                <th>Expected arrival</th>
                <th>Status / GPS</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {trips.map((t) => (
                <tr key={t.id}>
                  <td>
                    <strong>{feed.buses.find((b) => b.id === t.bus_id)?.plate_number}</strong>
                    <small>{feed.buses.find((b) => b.id === t.bus_id)?.name}</small>
                  </td>
                  <td>
                    {feed.routes.find((r) => r.id === t.route_id)?.route_name}
                    {t.terminal_review_required && <small>Terminal review required</small>}
                  </td>
                  <td>
                    {date(t.departure_at)}
                    <small>{time(t.departure_at)} PHT</small>
                  </td>
                  <td>
                    {t.scheduled_arrival_at ? (
                      <>
                        {date(t.scheduled_arrival_at)}
                        <small>{time(t.scheduled_arrival_at)} PHT</small>
                      </>
                    ) : (
                      'Not recorded'
                    )}
                  </td>
                  <td>
                    <ExpectedArrival trip={t} />
                  </td>
                  <td>
                    <Status value={t.status} />
                    <small>
                      {locationAge(feed.locations.find((l) => l.trip_id === t.id)?.updated_at)}
                    </small>
                  </td>
                  <td>
                    <button className="text-button" onClick={() => setSelected(t.id)}>
                      View trip
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No matching schedules">
          An Employee must publish schedules between registered terminals.
        </Empty>
      )}
      <p className="panel-footnote">
        Schedules and predictions are shown separately in Philippine time. Live estimates need fresh
        GPS and valid road data.
      </p>
      {selected && <BusDetails tripId={selected} onClose={() => setSelected(undefined)} />}
    </section>
  )
}
