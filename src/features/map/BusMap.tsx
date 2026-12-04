import { useEffect, useMemo, useState } from 'react'
import { MapContainer, Marker, TileLayer, Polyline, Popup, Circle, useMap } from 'react-leaflet'
import { divIcon, latLngBounds } from 'leaflet'
import type { PublicFeed } from '../../types'
import type { Coordinate } from './routeGeometry'
import { getRouteGuides, validCoordinate, escapeHtml } from './routeGeometry'
import { requestRoadRoute, routingConfigured } from './roadRouting'
import { isFresh, locationAge } from '../../lib/utils'
import { liveMapFeed } from './liveMap'
function Fit({ points, keyValue }: { points: Coordinate[]; keyValue: string }) {
  const map = useMap()
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])
  useEffect(() => {
    if (points.length) map.fitBounds(latLngBounds(points), { padding: [35, 35], maxZoom: 15 })
  }, [keyValue, map])
  return null
}
const icon = (text: string, kind: string) =>
  divIcon({
    className: 'map-symbol-wrapper',
    html: `<span class="map-symbol map-symbol-${kind}">${escapeHtml(text)}</span>`,
    iconSize: [32, 38],
    iconAnchor: [16, 35],
  })
export function BusMap({
  feed: sourceFeed,
  selected,
  onSelect,
  large = false,
  selectedRoute,
}: {
  feed: PublicFeed
  selected?: string
  onSelect?: (id: string) => void
  large?: boolean
  selectedRoute?: string
}) {
  const feed = useMemo(() => liveMapFeed(sourceFeed), [sourceFeed]),
    guides = useMemo(
      () => getRouteGuides(feed, selected, selectedRoute),
      [feed, selected, selectedRoute],
    )
  const [roads, setRoads] = useState<Record<string, Coordinate[]>>({}),
    [error, setError] = useState(''),
    [, setTick] = useState(0)
  const routeKey = JSON.stringify(guides.map((g) => [g.routeId, g.coordinates, g.roadPath]))
  useEffect(() => {
    let disposed = false
    setError('')
    for (const guide of guides) {
      if (!guide.roadPath && guide.coordinates.length >= 2 && routingConfigured())
        void requestRoadRoute(guide.coordinates)
          .then((r) => {
            if (!disposed) setRoads((old) => ({ ...old, [guide.routeId]: r.coordinates }))
          })
          .catch(() => {
            if (!disposed)
              setError('Road route unavailable. Dashed lines connect terminal endpoints only.')
          })
    }
    return () => {
      disposed = true
    }
  }, [routeKey])
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 15000)
    return () => clearInterval(timer)
  }, [])
  const locations = feed.locations.filter(
    (l) => (!selected || l.trip_id === selected) && validCoordinate(l.latitude, l.longitude),
  )
  const terminalIds = new Set(
    feed.trips
      .filter((t) => !selected || t.id === selected)
      .flatMap((t) => [t.origin_terminal_id, t.destination_terminal_id]),
  )
  const terminals = sourceFeed.terminals.filter(
    (t) => terminalIds.has(t.id) || (!selected && t.status === 'active' && !t.archived_at),
  )
  const points: Coordinate[] = [
    ...guides.flatMap((g) => g.coordinates),
    ...locations.map((l) => [Number(l.latitude), Number(l.longitude)] as Coordinate),
    ...terminals.map((t) => [Number(t.latitude), Number(t.longitude)] as Coordinate),
  ]
  const first: Coordinate = [
    Number(import.meta.env.VITE_MAP_LAT || 13.2233),
    Number(import.meta.env.VITE_MAP_LNG || 120.596),
  ]
  return (
    <section
      className={`bus-map-shell ${large ? 'map-large' : ''}`}
      aria-label="Live bus and terminal map"
    >
      <MapContainer
        center={first}
        zoom={12}
        scrollWheelZoom={false}
        className="bus-map"
        style={{ height: large ? 560 : 420, width: '100%' }}
      >
        <TileLayer
          attribution={import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; OpenStreetMap contributors'}
          url={
            import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
          }
        />
        <Fit points={points} keyValue={JSON.stringify([selected, selectedRoute, points.length])} />
        {guides.map((g) => {
          const path = g.roadPath ?? roads[g.routeId]
          return (
            <Polyline
              key={g.routeId + JSON.stringify(path)}
              positions={path ?? g.coordinates}
              pathOptions={{ color: '#163757', weight: 4, dashArray: path ? undefined : '7 9' }}
            />
          )
        })}
        {terminals.map((t) => (
          <Marker
            key={t.id}
            position={[Number(t.latitude), Number(t.longitude)]}
            title={`Terminal: ${t.name}`}
            icon={icon('T', 'stop')}
          >
            <Popup>
              <strong>{t.name}</strong>
              <p>{t.address}</p>
              <p>{t.status === 'inactive' ? 'Inactive terminal' : 'Registered terminal'}</p>
            </Popup>
          </Marker>
        ))}
        {locations.map((l) => {
          const trip = feed.trips.find((t) => t.id === l.trip_id),
            bus = feed.buses.find((b) => b.id === trip?.bus_id),
            fresh = isFresh(l.updated_at)
          return (
            <Marker
              key={l.trip_id}
              position={[Number(l.latitude), Number(l.longitude)]}
              title={`Bus ${bus?.plate_number ?? ''}${fresh ? '' : ' — outdated GPS'}`}
              opacity={fresh ? 1 : 0.45}
              icon={icon('B', 'bus')}
              eventHandlers={{ click: () => onSelect?.(l.trip_id) }}
            >
              <Popup>
                <strong>{bus?.plate_number}</strong>
                <p>{locationAge(l.updated_at)}</p>
                {!fresh && <p>Outdated GPS. Current position is unknown.</p>}
              </Popup>
            </Marker>
          )
        })}
        {selected &&
          locations
            .filter((l) => l.trip_id === selected && l.accuracy_m != null)
            .map((l) => (
              <Circle
                key={'accuracy' + l.trip_id}
                center={[Number(l.latitude), Number(l.longitude)]}
                radius={l.accuracy_m!}
                pathOptions={{ weight: 1, fillOpacity: 0.08 }}
              />
            ))}
      </MapContainer>
      <p className="panel-footnote">
        T: registered terminal · B: reported bus GPS · Faded markers: outdated position.{' '}
        {error || (!routingConfigured() ? 'Dashed lines are terminal endpoint guides.' : '')}
      </p>
    </section>
  )
}
