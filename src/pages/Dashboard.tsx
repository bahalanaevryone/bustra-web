import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Menu,
  X,
  LogOut,
  LayoutDashboard,
  MapPin,
  BusFront,
  Users,
  CalendarDays,
  Navigation,
  UserRound,
} from 'lucide-react'
import type { Entity, Trip } from '../types'
import { useAuth } from '../features/auth/AuthProvider'
import { useData } from '../hooks/useData'
import { useOperations } from '../hooks/useOperations'
import type { Operations } from '../hooks/useOperations'
import { useLocationSharing } from '../hooks/useLocationSharing'
import { Brand, Notice, Status, Empty, Loading, Modal } from '../components/ui'
import { rpc } from '../lib/supabase/client'
import { date, time, errorMessage } from '../lib/utils'
import { EntityEditor, entityNames } from '../features/admin/EntityEditor'
import type { RecordData } from '../features/admin/EntityEditor'
import { RoleAudit } from '../features/admin/RoleAudit'
import { BusMap } from '../features/map/BusMap'
import { EtaPanel } from '../features/eta/EtaPanel'
import { AiStatus } from '../features/eta/AiStatus'
import { TerminalInsights } from '../features/eta/TerminalInsights'
import { RouteDiagnostics } from '../features/eta/RouteDiagnostics'
import { ExpectedArrival } from '../features/terminals/TerminalBoard'
const adminTabs = [
  { key: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'insights', label: 'Terminal insights', icon: LayoutDashboard },
  { key: 'terminals', label: 'Terminal Management', icon: MapPin },
  { key: 'buses', label: 'Bus Management', icon: BusFront },
  { key: 'profiles', label: 'User Management', icon: Users },
  { key: 'trips', label: 'Schedule Monitoring', icon: CalendarDays },
  { key: 'create', label: 'Create Schedule', icon: CalendarDays },
  { key: 'map', label: 'Live Map', icon: Navigation },
]
const employeeTabs = [
  { key: 'overview', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'insights', label: 'Terminal insights', icon: LayoutDashboard },
  { key: 'trips', label: 'Bus Schedules', icon: CalendarDays },
  { key: 'create', label: 'Create Schedule', icon: CalendarDays },
  { key: 'operations', label: 'Active Trips', icon: BusFront },
  { key: 'map', label: 'Live Map', icon: Navigation },
]
export function Dashboard({ kind }: { kind: 'admin' | 'employee' }) {
  const admin = kind === 'admin',
    { user, profile, logout } = useAuth(),
    { data, error: loadError, loading, refresh } = useOperations(),
    { feed, refresh: refreshFeed } = useData()
  const [params, setParams] = useSearchParams(),
    tabs = admin ? adminTabs : employeeTabs,
    tab =
      admin && params.get('tab') === 'roles'
        ? 'profiles'
        : tabs.some((t) => t.key === params.get('tab'))
          ? params.get('tab')!
          : 'overview'
  const [mobile, setMobile] = useState(false),
    [query, setQuery] = useState(''),
    [filter, setFilter] = useState(''),
    [editor, setEditor] = useState<{ entity: Entity; record?: RecordData }>(),
    [selected, setSelected] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [reason, setReason] = useState(''),
    [parked, setParked] = useState(false)
  const [scheduleView, setScheduleView] = useState<'upcoming' | 'active' | 'history'>('upcoming')
  const [scheduleDate, setScheduleDate] = useState('')
  const [cancelTarget, setCancelTarget] = useState<Trip>()
  const [detailTrip, setDetailTrip] = useState<Trip>()
  const dayOf = (value: string) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(value))
  const trip =
    data.trips.find((t) => t.id === selected) ??
    data.trips.find((t) => t.driver_id === user?.id && t.status === 'active') ??
    data.trips.find((t) => t.driver_id === user?.id && ['scheduled', 'arrived'].includes(t.status))
  const canOperate = !admin && trip?.driver_id === user?.id && profile?.role === 'employee'
  const gps = useLocationSharing(
    trip?.id,
    canOperate && trip?.status === 'active' && !trip.terminal_review_required,
  )
  useEffect(() => {
    setParked(false)
    setReason('')
  }, [trip?.id])
  useEffect(() => {
    setEditor(undefined)
    setQuery('')
    setFilter('')
  }, [kind, user?.id])
  useEffect(() => {
    if (admin && params.get('tab') === 'roles') {
      setParams({ tab: 'profiles' }, { replace: true })
    } else if (params.get('tab') === 'create') {
      setEditor({ entity: 'trips' })
      setParams({ tab: 'trips' }, { replace: true })
    }
  }, [admin, params, setParams])
  async function reload() {
    await Promise.all([refresh(), refreshFeed()])
  }
  async function action(name: string, args: Record<string, unknown>, success: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await rpc(name, args)
      setMessage(success)
      await reload()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  function changeTab(key: string) {
    if (key === 'create') {
      setEditor({ entity: 'trips' })
      key = 'trips'
    }
    setParams(key === 'overview' ? {} : { tab: key })
    setQuery('')
    setFilter('')
    setMobile(false)
  }
  const entities = ['terminals', 'buses', 'profiles', 'routes', 'trips']
  const entity = entities.includes(tab) ? (tab as Entity) : null
  const rows = entity
    ? (data[entity] as unknown as RecordData[]).filter(
        (r) =>
          `${JSON.stringify(r)} ${entity === 'trips' ? `${data.buses.find((b) => b.id === r.bus_id)?.plate_number} ${data.routes.find((route) => route.id === r.route_id)?.route_name} ${data.terminals.find((t) => t.id === r.origin_terminal_id)?.name} ${data.terminals.find((t) => t.id === r.destination_terminal_id)?.name}` : ''}`
            .toLowerCase()
            .includes(query.toLowerCase()) &&
          (!filter || (entity === 'profiles' ? r.role : r.status) === filter) &&
          (entity !== 'trips' ||
            ((!scheduleDate || dayOf(String(r.departure_at)) === scheduleDate) &&
              (scheduleView === 'active'
                ? r.status === 'active'
                : scheduleView === 'history'
                  ? ['arrived', 'completed', 'cancelled'].includes(String(r.status)) ||
                    (['scheduled', 'delayed'].includes(String(r.status)) &&
                      Date.parse(String(r.departure_at)) < Date.now())
                  : ['scheduled', 'delayed'].includes(String(r.status)) &&
                    Date.parse(String(r.departure_at)) >= Date.now()))),
      )
    : []
  const canEditTrip = (t: Trip) =>
    (t.created_by === user?.id || t.driver_id === user?.id) &&
    (!admin || ['scheduled', 'delayed'].includes(t.status)) &&
    !['completed', 'cancelled', 'arrived'].includes(t.status) &&
    (t.status !== 'active' || t.terminal_review_required)
  return (
    <div className="dashboard-layout">
      <a className="skip-link" href="#dashboard-main">
        Skip to content
      </a>
      <aside className={`dashboard-sidebar ${mobile ? 'sidebar-open' : ''}`}>
        <Brand light />
        <span className="sidebar-label">TERMINAL OPERATIONS</span>
        <nav aria-label="Dashboard navigation">
          {tabs.map((t) => (
            <button
              className={tab === t.key ? 'active' : ''}
              key={t.key}
              onClick={() => changeTab(t.key)}
            >
              <t.icon size={18} />
              {t.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link to="/account" className="sidebar-profile" aria-label="Profile">
            <span className="sidebar-profile-icon">
              <UserRound size={19} aria-hidden="true" />
            </span>
            <span className="sidebar-profile-copy">
              <span>Profile</span>
              <strong>
                {profile?.first_name} {profile?.last_name}
              </strong>
              <small>{profile?.role}</small>
            </span>
          </Link>
          <button
            className="button sidebar-logout"
            onClick={() => {
              gps.stop()
              void logout().catch((e) => setError(errorMessage(e)))
            }}
          >
            <LogOut size={16} />
            Log out
          </button>
        </div>
      </aside>
      <div className="dashboard-body">
        <header className="dashboard-header">
          <button
            className="icon-button menu-toggle"
            aria-label="Toggle dashboard navigation"
            aria-expanded={mobile}
            onClick={() => setMobile(!mobile)}
          >
            {mobile ? <X /> : <Menu />}
          </button>
          <span className="breadcrumb">BUSTRA / {tabs.find((t) => t.key === tab)?.label}</span>
        </header>
        <main id="dashboard-main" className="dashboard-main">
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                {admin ? 'TERMINAL MONITORING' : 'YOUR DAILY OPERATIONS'}
              </span>
              <h1>
                {tab === 'overview'
                  ? `${admin ? 'Admin' : 'Employee'} dashboard`
                  : tabs.find((t) => t.key === tab)?.label}
              </h1>
              <p>
                {admin
                  ? 'Manage terminals, buses and accounts. Create schedules and monitor arrivals.'
                  : 'Create terminal schedules and manage your assigned bus trips.'}
              </p>
            </div>
            <button className="button button-outline" disabled={busy} onClick={() => void reload()}>
              Refresh
            </button>
          </div>
          {(error || loadError) && <Notice tone="error">{error || loadError}</Notice>}
          {message && <Notice tone="success">{message}</Notice>}
          {loading && <Loading />}
          {tab === 'overview' && (
            <>
              <div className="terminal-cards">
                {[
                  ['Total Registered Terminals', data.terminals.length],
                  ['Total Registered Buses', data.buses.length],
                  ['Active trips', data.trips.filter((t) => t.status === 'active').length],
                  ...(admin
                    ? [
                        ['Total Users', data.profiles.filter((p) => p.role === 'user').length],
                        [
                          'Total Employees',
                          data.profiles.filter((p) => p.role === 'employee').length,
                        ],
                      ]
                    : []),
                  [
                    'Verified terminal arrivals',
                    data.trips.filter((t) => t.actual_arrival_at).length,
                  ],
                ].map(([name, value]) => (
                  <section className="card" key={name}>
                    <h2>{value}</h2>
                    <p>{name}</p>
                  </section>
                ))}
              </div>
              <section className="card">
                <h2>{admin ? 'Registry and terminal review' : 'Schedules and trip operations'}</h2>
                <p>
                  {admin
                    ? `${data.buses.filter((b) => b.terminal_review_required).length} legacy buses and ${data.trips.filter((t) => t.terminal_review_required && !['completed', 'cancelled'].includes(t.status)).length} unfinished legacy schedules need explicit terminal review. No associations were invented.`
                    : 'Select registered buses and terminals, create schedules and operate only your assigned trips.'}
                </p>
                <button
                  className="button button-primary"
                  onClick={() => changeTab(admin ? 'terminals' : 'trips')}
                >
                  {admin ? 'Manage terminals' : 'Manage schedules'}
                </button>
              </section>
              <BusMap feed={feed} />
            </>
          )}
          {tab === 'map' && <BusMap feed={feed} large />}
          {tab === 'insights' && <TerminalInsights />}
          {tab === 'overview' && admin && (
            <details className="card">
              <summary>AI prediction status</summary>
              <AiStatus />
            </details>
          )}
          {tab === 'operations' && !admin && (
            <section className="card eta-admin-panel">
              <div className="eta-admin-content">
                <h2>Assigned trip operations</h2>
                <label className="field">
                  <span>Assigned trip</span>
                  <select value={trip?.id ?? ''} onChange={(e) => setSelected(e.target.value)}>
                    <option value="">Choose trip</option>
                    {data.trips
                      .filter(
                        (t) =>
                          t.driver_id === user?.id &&
                          !['completed', 'cancelled'].includes(t.status),
                      )
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {data.buses.find((b) => b.id === t.bus_id)?.plate_number} ·{' '}
                          {data.routes.find((r) => r.id === t.route_id)?.route_name} · {t.status}
                        </option>
                      ))}
                  </select>
                </label>

                {!trip ? (
                  <Empty title="No assigned trip">
                    Create a terminal schedule or have an Employee assign you.
                  </Empty>
                ) : (
                  <>
                    <Status value={trip.status} />
                    {trip.terminal_review_required && (
                      <Notice>
                        This legacy trip needs reviewed bus and terminal assignments. Edit its
                        schedule after Admin registers the actual terminals.
                      </Notice>
                    )}
                    <p>
                      Driver:{' '}
                      {data.profiles.find((p) => p.id === trip.driver_id)?.first_name ??
                        'Unassigned'}
                    </p>
                    <p>
                      Passenger count: {trip.onboard_count} /{' '}
                      {data.buses.find((b) => b.id === trip.bus_id)?.capacity}
                    </p>
                    <div className="inline-actions">
                      <button
                        className="button button-primary"
                        disabled={
                          busy ||
                          !canOperate ||
                          trip.status !== 'scheduled' ||
                          trip.terminal_review_required
                        }
                        onClick={() =>
                          void action(
                            'manage_trip',
                            { p_id: trip.id, p_data: { status: 'active' } },
                            'Trip started.',
                          )
                        }
                      >
                        Start trip
                      </button>
                      <button
                        className="button button-outline"
                        disabled={busy || !canOperate || trip.status !== 'arrived'}
                        onClick={() =>
                          void action(
                            'manage_trip',
                            { p_id: trip.id, p_data: { status: 'completed' } },
                            'Trip completed; verified history retained.',
                          )
                        }
                      >
                        Complete trip
                      </button>
                      <button
                        className="button button-outline"
                        disabled={
                          busy ||
                          trip.driver_id !== user?.id ||
                          !['scheduled', 'delayed'].includes(trip.status)
                        }
                        onClick={() => setCancelTarget(trip)}
                      >
                        Cancel trip
                      </button>
                    </div>
                    <div className="inline-actions">
                      <button
                        className="button button-outline"
                        disabled={
                          busy || !canOperate || trip.status !== 'active' || trip.onboard_count <= 0
                        }
                        onClick={() =>
                          void action(
                            'adjust_passengers',
                            { p_trip: trip.id, p_delta: -1 },
                            'Passenger count updated.',
                          )
                        }
                      >
                        − Passenger
                      </button>
                      <button
                        className="button button-outline"
                        disabled={
                          busy ||
                          !canOperate ||
                          trip.status !== 'active' ||
                          trip.onboard_count >=
                            (data.buses.find((b) => b.id === trip.bus_id)?.capacity ?? 0)
                        }
                        onClick={() =>
                          void action(
                            'adjust_passengers',
                            { p_trip: trip.id, p_delta: 1 },
                            'Passenger count updated.',
                          )
                        }
                      >
                        + Passenger
                      </button>
                    </div>
                    <label className="checkbox-field">
                      <input
                        type="checkbox"
                        checked={parked}
                        onChange={(e) => setParked(e.target.checked)}
                      />
                      I am safely parked and authorized to use the tracking controls.
                    </label>
                    <div className="inline-actions">
                      <button
                        className="button button-primary"
                        disabled={
                          !canOperate ||
                          !parked ||
                          trip.status !== 'active' ||
                          trip.terminal_review_required ||
                          gps.sharing
                        }
                        onClick={gps.start}
                      >
                        Start Sharing Location
                      </button>
                      <button
                        className="button button-outline"
                        disabled={!gps.sharing}
                        onClick={gps.stop}
                      >
                        Stop Sharing Location
                      </button>
                    </div>
                    <p role="status">{gps.status}</p>
                    <p>{gps.collectionStatus}</p>
                    <p className="form-help">
                      Keep this browser active with precise location enabled. Reporting stops when
                      the page closes. Do not operate controls while driving.
                    </p>
                    <EtaPanel tripId={trip.id} />
                    <BusMap feed={feed} selected={trip.id} />
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        void action(
                          'confirm_terminal_arrival',
                          { p_trip: trip.id, p_reason: reason },
                          'Terminal arrival verified and audited.',
                        )
                      }}
                    >
                      <label className="field">
                        <span>Arrival confirmation reason</span>
                        <input
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                          minLength={5}
                          maxLength={500}
                          required
                          placeholder="Confirm the actual terminal stop"
                        />
                      </label>
                      <button
                        className="button button-primary"
                        disabled={
                          busy ||
                          !canOperate ||
                          !parked ||
                          trip.status !== 'active' ||
                          reason.trim().length < 5
                        }
                      >
                        Confirm terminal arrival
                      </button>
                      <p className="form-help">
                        Needs consecutive accurate GPS fixes within 50 m spanning 30 seconds. A
                        passing bus or button click alone does not prove arrival.
                      </p>
                    </form>
                  </>
                )}
              </div>
            </section>
          )}
          {entity && (
            <section className="card">
              {entity === 'trips' && (
                <div className="schedule-views" role="group" aria-label="Schedule views">
                  {(['upcoming', 'active', 'history'] as const).map((view) => (
                    <button
                      key={view}
                      className={scheduleView === view ? 'active' : ''}
                      aria-pressed={scheduleView === view}
                      onClick={() => {
                        setScheduleView(view)
                        setFilter('')
                      }}
                    >
                      {view === 'upcoming'
                        ? 'Upcoming Schedules'
                        : view === 'active'
                          ? 'Active Trips'
                          : 'History'}
                    </button>
                  ))}
                </div>
              )}
              <div className="table-toolbar">
                <label className="field">
                  <span>Search {entity}</span>
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                {entity === 'trips' && (
                  <label className="field">
                    <span>Departure date (PHT)</span>
                    <input
                      type="date"
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                    />
                  </label>
                )}
                {['terminals', 'buses', 'trips', 'profiles'].includes(entity) && (
                  <label className="field">
                    <span>Filter {entity === 'profiles' ? 'role' : 'status'}</span>
                    <select value={filter} onChange={(e) => setFilter(e.target.value)}>
                      <option value="">All</option>
                      {(entity === 'profiles'
                        ? ['user', 'employee', 'admin']
                        : entity === 'trips'
                          ? ['scheduled', 'active', 'arrived', 'completed', 'cancelled']
                          : ['active', 'inactive']
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {((admin && ['terminals', 'buses'].includes(entity)) || entity === 'trips') && (
                  <button className="button button-primary" onClick={() => setEditor({ entity })}>
                    Add {entityNames[entity]}
                  </button>
                )}
                {entity === 'trips' && admin && (
                  <p>
                    Create schedules and assign Employee drivers. You can edit or cancel your own
                    unstarted schedules; assigned Employees operate the trips.
                  </p>
                )}
              </div>
              {rows.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        {entity === 'terminals' ? (
                          <>
                            <th>Terminal</th>
                            <th>Address / location</th>
                            <th>Status</th>
                            <th>Assigned buses</th>
                          </>
                        ) : entity === 'buses' ? (
                          <>
                            <th>Plate / name</th>
                            <th>Capacity</th>
                            <th>Home terminal</th>
                            <th>Status</th>
                          </>
                        ) : entity === 'profiles' ? (
                          <>
                            <th>Name</th>
                            <th>Role</th>
                          </>
                        ) : entity === 'routes' ? (
                          <>
                            <th>Route</th>
                            <th>Registered terminals</th>
                            <th>Road review</th>
                          </>
                        ) : (
                          <>
                            <th>Bus / route</th>
                            <th>Origin terminal</th>
                            <th>Destination terminal</th>
                            <th>Departure</th>
                            <th>Scheduled arrival</th>
                            <th>Actual arrival</th>
                            <th>Predicted arrival</th>
                            <th>Status</th>
                          </>
                        )}
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const id = String(row.id),
                          t = entity === 'trips' ? data.trips.find((t) => t.id === id) : undefined
                        return (
                          <tr key={id}>
                            {entity === 'terminals' ? (
                              <>
                                <td>
                                  <strong>{row.name}</strong>
                                </td>
                                <td>
                                  {row.address}
                                  <small>
                                    {row.latitude}, {row.longitude}
                                  </small>
                                </td>
                                <td>{row.archived_at ? 'Archived' : row.status}</td>
                                <td>
                                  {data.buses.filter((b) => b.home_terminal_id === id).length}
                                </td>
                              </>
                            ) : entity === 'buses' ? (
                              <>
                                <td>
                                  <strong>{row.plate_number}</strong>
                                  <small>{row.name ?? 'Name review required'}</small>
                                </td>
                                <td>{row.capacity}</td>
                                <td>
                                  {data.terminals.find((d) => d.id === row.home_terminal_id)
                                    ?.name ?? 'Home terminal review required'}
                                </td>
                                <td>{row.status}</td>
                              </>
                            ) : entity === 'profiles' ? (
                              <>
                                <td>
                                  {row.first_name} {row.last_name}
                                </td>
                                <td>{row.role}</td>
                              </>
                            ) : entity === 'routes' ? (
                              <>
                                <td>{row.route_name}</td>
                                <td>
                                  {row.origin_terminal_id
                                    ? 'Registered'
                                    : 'Legacy mapping required'}
                                </td>
                                <td>{row.is_approved ? 'Reviewed' : 'Not reviewed'}</td>
                              </>
                            ) : t ? (
                              <>
                                <td>
                                  {data.buses.find((b) => b.id === t.bus_id)?.plate_number}
                                  <small>
                                    {data.routes.find((r) => r.id === t.route_id)?.route_name}
                                  </small>
                                  {t.terminal_review_required && (
                                    <small>Terminal review required</small>
                                  )}
                                </td>
                                <td>
                                  {data.terminals.find(
                                    (terminal) => terminal.id === t.origin_terminal_id,
                                  )?.name ??
                                    data.routes.find((r) => r.id === t.route_id)?.origin ??
                                    'Review required'}
                                </td>
                                <td>
                                  {data.terminals.find(
                                    (terminal) => terminal.id === t.destination_terminal_id,
                                  )?.name ??
                                    data.routes.find((r) => r.id === t.route_id)?.destination ??
                                    'Review required'}
                                </td>
                                <td>
                                  {date(t.departure_at)}
                                  <small>{time(t.departure_at)} PHT</small>
                                </td>
                                <td>
                                  {t.scheduled_arrival_at
                                    ? `${date(t.scheduled_arrival_at)}, ${time(t.scheduled_arrival_at)} PHT`
                                    : 'Not recorded'}
                                </td>
                                <td>
                                  {t.actual_arrival_at
                                    ? `${date(t.actual_arrival_at)}, ${time(t.actual_arrival_at)} PHT`
                                    : 'Not recorded'}
                                </td>
                                <td>
                                  {feed.trips.some((f) => f.id === t.id) ? (
                                    <ExpectedArrival trip={t} />
                                  ) : t.actual_arrival_at ? (
                                    `${time(t.actual_arrival_at)} PHT · verified`
                                  ) : (
                                    'Unavailable'
                                  )}
                                </td>
                                <td>
                                  <Status value={t.status} />
                                </td>
                              </>
                            ) : null}
                            {
                              <td className="table-action-cell">
                                <div className="table-actions">
                                  {t && (
                                    <button
                                      className="text-button"
                                      aria-label={`View schedule ${data.buses.find((b) => b.id === t.bus_id)?.plate_number}`}
                                      onClick={() => setDetailTrip(t)}
                                    >
                                      Details
                                    </button>
                                  )}
                                  {((admin && entity !== 'trips') || (t && canEditTrip(t))) && (
                                    <button
                                      className="text-button"
                                      aria-label={`Edit ${entityNames[entity]} ${row.name ?? row.plate_number ?? row.route_name ?? row.first_name ?? id}`}
                                      onClick={() => setEditor({ entity, record: row })}
                                    >
                                      {t?.terminal_review_required
                                        ? 'Review legacy schedule'
                                        : 'Edit'}
                                    </button>
                                  )}
                                  {t &&
                                    ['scheduled', 'delayed'].includes(t.status) &&
                                    (t.created_by === user?.id || t.driver_id === user?.id) && (
                                      <button
                                        className="text-button danger-text"
                                        aria-label={`Cancel schedule ${data.buses.find((b) => b.id === t.bus_id)?.plate_number}`}
                                        disabled={busy}
                                        onClick={() => {
                                          setError('')
                                          setCancelTarget(t)
                                        }}
                                      >
                                        Cancel schedule
                                      </button>
                                    )}
                                  {admin && entity === 'terminals' && !row.archived_at && (
                                    <button
                                      className="text-button"
                                      disabled={busy}
                                      onClick={() =>
                                        void action(
                                          'archive_terminal',
                                          { p_id: id },
                                          'Terminal archived; history retained.',
                                        )
                                      }
                                    >
                                      Archive
                                    </button>
                                  )}
                                  {admin && ['terminals', 'buses'].includes(entity) && (
                                    <button
                                      className="text-button danger-text"
                                      disabled={busy}
                                      onClick={() => {
                                        if (
                                          window.confirm(
                                            'Delete this unused registry record? Referenced history prevents deletion.',
                                          )
                                        )
                                          void action(
                                            'admin_delete',
                                            { p_entity: entity, p_id: id },
                                            'Unused registry record deleted.',
                                          )
                                      }}
                                    >
                                      Delete
                                    </button>
                                  )}
                                </div>
                              </td>
                            }
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title={
                    entity === 'trips'
                      ? `No ${scheduleView === 'history' ? 'schedule history' : scheduleView === 'active' ? 'active trips' : 'upcoming schedules'} found`
                      : 'No matching records'
                  }
                >
                  {entity === 'trips'
                    ? 'Try another view, search or date. Cancelled and completed records stay in History.'
                    : 'Register actual terminals and buses before creating terminal schedules.'}
                </Empty>
              )}
            </section>
          )}
          {tab === 'terminals' && admin && (
            <details className="card">
              <summary>Review legacy terminal assignments and road paths</summary>
              <LegacyRouteReview data={data} onSaved={reload} />
              <div className="eta-admin-content">
                {data.routes
                  .filter((r) => r.origin_terminal_id && r.destination_terminal_id)
                  .map((r) => (
                    <p key={r.id}>
                      {r.route_name}{' '}
                      <button
                        className="text-button"
                        onClick={() =>
                          setEditor({ entity: 'routes', record: r as unknown as RecordData })
                        }
                      >
                        Review road path
                      </button>
                    </p>
                  ))}
              </div>
            </details>
          )}
          {tab === 'operations' && !admin && (
            <details className="card">
              <summary>Check bus route and terminal GPS</summary>
              <RouteDiagnostics data={data} />
            </details>
          )}
          {tab === 'profiles' && admin && <RoleAudit profiles={data.profiles} />}
        </main>
        <footer className="dashboard-footer">
          BUSTRA · Terminal scheduling and arrival monitoring
        </footer>
      </div>
      {cancelTarget && (
        <Modal
          title="Cancel this schedule?"
          onClose={() => {
            if (!busy) setCancelTarget(undefined)
          }}
        >
          <p>
            The schedule will move to History as Cancelled. Its bus, terminals and existing records
            will be preserved.
          </p>
          <p>
            <strong>{data.buses.find((b) => b.id === cancelTarget.bus_id)?.plate_number}</strong> ·{' '}
            {date(cancelTarget.departure_at)}, {time(cancelTarget.departure_at)} PHT
          </p>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="modal-actions">
            <button
              className="button button-outline"
              disabled={busy}
              onClick={() => setCancelTarget(undefined)}
            >
              Keep schedule
            </button>
            <button
              className="button button-danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true)
                setError('')
                try {
                  await rpc('cancel_schedule', { p_trip: cancelTarget.id })
                  setCancelTarget(undefined)
                  setMessage('Schedule cancelled. The record is preserved in History.')
                  setScheduleView('history')
                  setFilter('')
                  setQuery('')
                  setScheduleDate('')
                  await reload()
                } catch (e) {
                  setError(errorMessage(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              {busy ? 'Cancelling…' : 'Confirm cancellation'}
            </button>
          </div>
        </Modal>
      )}
      {detailTrip && (
        <Modal title="Schedule details" onClose={() => setDetailTrip(undefined)}>
          <dl className="schedule-detail">
            {[
              ['Bus', data.buses.find((b) => b.id === detailTrip.bus_id)?.plate_number],
              [
                'Origin',
                data.terminals.find((t) => t.id === detailTrip.origin_terminal_id)?.name ??
                  data.routes.find((r) => r.id === detailTrip.route_id)?.origin,
              ],
              [
                'Destination',
                data.terminals.find((t) => t.id === detailTrip.destination_terminal_id)?.name ??
                  data.routes.find((r) => r.id === detailTrip.route_id)?.destination,
              ],
              [
                'Departure',
                new Date(detailTrip.departure_at).toLocaleString('en-PH', {
                  timeZone: 'Asia/Manila',
                }) + ' PHT',
              ],
              [
                'Scheduled arrival',
                detailTrip.scheduled_arrival_at
                  ? new Date(detailTrip.scheduled_arrival_at).toLocaleString('en-PH', {
                      timeZone: 'Asia/Manila',
                    }) + ' PHT'
                  : 'Not recorded',
              ],
              [
                'Actual arrival',
                detailTrip.actual_arrival_at
                  ? new Date(detailTrip.actual_arrival_at).toLocaleString('en-PH', {
                      timeZone: 'Asia/Manila',
                    }) + ' PHT'
                  : 'Not recorded',
              ],
              ['Status', detailTrip.status],
            ].map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value || 'Review required'}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {editor && (admin || editor.entity === 'trips') && (
        <EntityEditor
          entity={editor.entity}
          record={editor.record}
          data={data}
          onClose={() => setEditor(undefined)}
          onSaved={reload}
        />
      )}
    </div>
  )
}
function LegacyRouteReview({ data, onSaved }: { data: Operations; onSaved: () => Promise<void> }) {
  const [route, setRoute] = useState(''),
    [origin, setOrigin] = useState(''),
    [destination, setDestination] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const selected = data.routes.find((r) => r.id === route),
    terminals = data.terminals.filter((t) => t.status === 'active' && !t.archived_at)
  async function save() {
    setBusy(true)
    setError('')
    try {
      await rpc('review_legacy_route', {
        p_route: route,
        p_origin: origin,
        p_destination: destination,
      })
      await onSaved()
      setRoute('')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card eta-admin-panel">
      <div className="eta-admin-content">
        <h2>Legacy route terminal review</h2>
        <p>
          Compare the original labels and coordinates with actual registered terminals. Employees
          must separately review each legacy schedule and enter its actual planned arrival time.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <label className="field">
            <span>Legacy route</span>
            <select required value={route} onChange={(e) => setRoute(e.target.value)}>
              <option value="">Select unmapped route</option>
              {data.routes
                .filter((r) => !r.origin_terminal_id)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.route_name}
                  </option>
                ))}
            </select>
          </label>
          {selected && (
            <p>
              Original endpoints: {selected.origin} ({selected.origin_lat}, {selected.origin_lng}) →{' '}
              {selected.destination} ({selected.destination_lat}, {selected.destination_lng})
            </p>
          )}
          {(['origin', 'destination'] as const).map((k) => (
            <label className="field" key={k}>
              <span>Reviewed {k} terminal</span>
              <select
                required
                value={k === 'origin' ? origin : destination}
                onChange={(e) => (k === 'origin' ? setOrigin : setDestination)(e.target.value)}
              >
                <option value="">Choose actual registered terminal</option>
                {terminals.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {error && <Notice tone="error">{error}</Notice>}
          <button className="button button-primary" disabled={busy || !route}>
            Confirm reviewed terminal mapping
          </button>
        </form>
      </div>
    </section>
  )
}
