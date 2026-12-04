import { useState } from 'react'
import type { Terminal } from '../../types'
import type { SelectedLocation } from '../schedules/scheduleRoutes'
import { LocationSearch } from '../schedules/LocationSearch'
import { ScheduleMap } from '../schedules/ScheduleMap'
import { Modal, Notice } from '../../components/ui'
import { rpc } from '../../lib/supabase/client'
import { errorMessage } from '../../lib/utils'
import '../../styles/schedule.css'
export function TerminalEditor({
  terminal,
  onClose,
  onSaved,
}: {
  terminal?: Terminal
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [name, setName] = useState(terminal?.name ?? ''),
    [address, setAddress] = useState(terminal?.address ?? ''),
    [status, setStatus] = useState(terminal?.status ?? 'active')
  const [point, setPoint] = useState<SelectedLocation | null>(
    terminal
      ? {
          label: terminal.address,
          lat: Number(terminal.latitude),
          lng: Number(terminal.longitude),
          source: 'map',
        }
      : null,
  )
  const [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const change = (next: SelectedLocation | null) => {
    if (next) next = { ...next, lat: Number(next.lat.toFixed(6)), lng: Number(next.lng.toFixed(6)) }
    setPoint(next)
    setConfirmed(false)
    if (next?.label) setAddress(next.label)
  }
  async function save() {
    if (!point || !confirmed) {
      setError('Select and confirm the exact terminal position.')
      return
    }
    setBusy(true)
    setError('')
    try {
      await rpc('admin_save', {
        p_entity: 'terminals',
        p_id: terminal?.id ?? null,
        p_data: { name, address, status, latitude: point.lat, longitude: point.lng },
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
    <Modal title={terminal ? 'Edit terminal' : 'Add terminal'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        <label className="field">
          <span>Terminal name</span>
          <input required maxLength={160} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <LocationSearch
          name="Terminal"
          value={point}
          onChange={change}
          onChooseMap={() => setConfirmed(false)}
          status="Search for an address or click the map. Drag the marker to adjust it."
        />
        <ScheduleMap
          origin={point}
          destination={null}
          path={null}
          approved={false}
          active="origin"
          onPlace={(_, p) => change({ label: address, lat: p[0], lng: p[1], source: 'map' })}
        />
        <label className="field">
          <span>Address / location name</span>
          <input
            required
            maxLength={500}
            value={address}
            onChange={(e) => {
              setAddress(e.target.value)
              setPoint((p) => (p ? { ...p, label: e.target.value } : p))
              setConfirmed(false)
            }}
          />
        </label>
        <div className="form-grid">
          {(['lat', 'lng'] as const).map((k) => (
            <label className="field" key={k}>
              <span>{k === 'lat' ? 'Latitude' : 'Longitude'}</span>
              <input
                type="number"
                readOnly
                step="0.000001"
                required
                min={k === 'lat' ? -90 : -180}
                max={k === 'lat' ? 90 : 180}
                value={point?.[k] ?? ''}
              />
            </label>
          ))}
        </div>
        <label className="field">
          <span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            required
          />
          I confirm this is the actual terminal location.
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="modal-actions">
          <button type="button" className="button button-outline" onClick={onClose}>
            Cancel
          </button>
          <button className="button button-primary" disabled={busy || !point || !confirmed}>
            {busy ? 'Saving…' : 'Save Terminal'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
