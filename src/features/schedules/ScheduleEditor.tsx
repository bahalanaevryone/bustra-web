import { useState } from 'react'
import type { Operations } from '../../hooks/useOperations'
import type { RecordData } from '../admin/EntityEditor'
import { Modal, Notice } from '../../components/ui'
import { rpc } from '../../lib/supabase/client'
import { errorMessage } from '../../lib/utils'
import { toPhtInput as pht, fromPhtInput } from './scheduleTime'
export function ScheduleEditor({
  record,
  data,
  onClose,
  onSaved,
}: {
  record?: RecordData
  data: Operations
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [bus, setBus] = useState(String(record?.bus_id ?? '')),
    [origin, setOrigin] = useState(String(record?.origin_terminal_id ?? '')),
    [destination, setDestination] = useState(String(record?.destination_terminal_id ?? ''))
  const [driver, setDriver] = useState(String(record?.driver_id ?? '')),
    [departureDate, setDay] = useState(pht(record?.departure_at).slice(0, 10)),
    [departureTime, setTime] = useState(pht(record?.departure_at).slice(11)),
    [arrival, setArrival] = useState(pht(record?.scheduled_arrival_at)),
    [status, setStatus] = useState(String(record?.status ?? 'scheduled'))
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const terminals = data.terminals.filter((t) => t.status === 'active' && !t.archived_at)
  const originName = data.terminals.find((t) => t.id === origin)?.name,
    destinationName = data.terminals.find((t) => t.id === destination)?.name
  async function save() {
    setBusy(true)
    setError('')
    try {
      if (origin === destination)
        throw new Error('Origin and destination must be different terminals.')
      const departureInput = `${departureDate}T${departureTime}`
      const departure =
          record?.departure_at && departureInput === pht(record.departure_at)
            ? String(record.departure_at)
            : fromPhtInput(departureInput),
        arrive =
          record?.scheduled_arrival_at && arrival === pht(record.scheduled_arrival_at)
            ? String(record.scheduled_arrival_at)
            : fromPhtInput(arrival)
      if (Date.parse(arrive) <= Date.parse(departure))
        throw new Error('Scheduled arrival must be later than departure.')
      await rpc('manage_trip', {
        p_id: record?.id ?? null,
        p_data: {
          bus_id: bus,
          origin_terminal_id: origin,
          destination_terminal_id: destination,
          driver_id: driver || null,
          departure_at: new Date(departure).toISOString(),
          scheduled_arrival_at: new Date(arrive).toISOString(),
          status,
        },
      })
      await onSaved()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={record ? 'Edit schedule' : 'Add schedule'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="field">
          <span>Select bus</span>
          <select value={bus} required onChange={(e) => setBus(e.target.value)}>
            <option value="">Choose registered bus</option>
            {data.buses
              .filter(
                (b) => b.status === 'active' && !b.terminal_review_required && b.home_terminal_id,
              )
              .map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name ?? b.plate_number} · {b.plate_number}
                </option>
              ))}
          </select>
        </label>
        {(['origin', 'destination'] as const).map((which) => (
          <label className="field" key={which}>
            <span>{which === 'origin' ? 'Origin Terminal' : 'Destination Terminal'}</span>
            <select
              required
              value={which === 'origin' ? origin : destination}
              onChange={(e) => (which === 'origin' ? setOrigin : setDestination)(e.target.value)}
            >
              <option value="">Choose registered terminal</option>
              {terminals.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        ))}
        <p>
          Generated route:{' '}
          <strong>
            {originName && destinationName
              ? `${originName} → ${destinationName}`
              : 'Select both terminals'}
          </strong>
        </p>
        <div className="form-grid">
          <label className="field">
            <span>Departure date (PHT)</span>
            <input
              type="date"
              required
              value={departureDate}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Departure time (PHT)</span>
            <input
              type="time"
              required
              value={departureTime}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        </div>
        <label className="field">
          <span>Scheduled arrival (PHT)</span>
          <input
            type="datetime-local"
            required
            value={arrival}
            onChange={(e) => setArrival(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Assigned driver</span>
          <select value={driver} onChange={(e) => setDriver(e.target.value)}>
            <option value="">Unassigned — assign before starting</option>
            {data.profiles
              .filter((p) => p.role === 'employee')
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.first_name} {p.last_name}
                </option>
              ))}
          </select>
        </label>
        {record && record.status !== 'active' && (
          <label className="field">
            <span>Status</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="scheduled">Scheduled</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </label>
        )}
        <p className="form-help">
          Admins and Employees can create schedules using registered buses and terminals. The
          assigned driver must be an Employee. The same bus and driver cannot have overlapping
          schedules.
        </p>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="modal-actions">
          <button type="button" className="button button-outline" onClick={onClose}>
            Cancel
          </button>
          <button className="button button-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save Schedule'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
