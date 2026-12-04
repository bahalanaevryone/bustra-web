import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useData } from '../hooks/useData'
import { BusMap } from '../features/map/BusMap'
import { BusDetails } from '../features/buses/BusDetails'
import { Status, Empty } from '../components/ui'
import { locationAge } from '../lib/utils'
import { ConnectionNotice } from './Home'
export function MapPage() {
  const { feed, loading } = useData(),
    [params, setParams] = useSearchParams(),
    selected = params.get('trip') ?? undefined,
    [terminal, setTerminal] = useState(''),
    [query, setQuery] = useState('')
  const trips = feed.trips.filter(
    (t) =>
      t.status === 'active' &&
      (!terminal || t.origin_terminal_id === terminal || t.destination_terminal_id === terminal) &&
      `${feed.buses.find((b) => b.id === t.bus_id)?.plate_number} ${feed.routes.find((r) => r.id === t.route_id)?.route_name}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  )
  useEffect(() => {
    if (selected && !loading && !feed.trips.some((t) => t.id === selected)) setParams({})
  }, [selected, loading, feed.trips, setParams])
  return (
    <div className="container page-space">
      <div className="page-heading">
        <div>
          <span className="eyebrow">FOLLOW YOUR JOURNEY</span>
          <h1>Live bus map</h1>
          <p>Track active buses and their destination terminal arrivals.</p>
        </div>
      </div>
      <ConnectionNotice />
      <div className="map-page-grid">
        <aside className="card">
          <div className="filter-panel">
            <label className="field">
              <span>Terminal</span>
              <select value={terminal} onChange={(e) => setTerminal(e.target.value)}>
                <option value="">All terminals</option>
                {feed.terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Search buses</span>
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
          </div>
          {trips.length ? (
            trips.map((t) => (
              <button className="map-bus-card" key={t.id} onClick={() => setParams({ trip: t.id })}>
                <strong>{feed.buses.find((b) => b.id === t.bus_id)?.plate_number}</strong>
                <span>{feed.routes.find((r) => r.id === t.route_id)?.route_name}</span>
                <Status value={t.status} />
                <small>
                  {locationAge(feed.locations.find((l) => l.trip_id === t.id)?.updated_at)}
                </small>
              </button>
            ))
          ) : (
            <Empty title="No active buses">Check scheduled arrivals or try another terminal.</Empty>
          )}
        </aside>
        <BusMap
          feed={{
            ...feed,
            trips,
            locations: feed.locations.filter((l) => trips.some((t) => t.id === l.trip_id)),
          }}
          selected={selected}
          onSelect={(id) => setParams({ trip: id })}
          large
        />
      </div>
      {selected && feed.trips.some((t) => t.id === selected) && (
        <BusDetails tripId={selected} onClose={() => setParams({})} />
      )}
    </div>
  )
}
