import { useState } from 'react'
import type { Entity } from '../../types'
import type { Operations } from '../../hooks/useOperations'
import type { Coordinate } from '../map/routeGeometry'
import { Modal, Notice } from '../../components/ui'
import { rpc } from '../../lib/supabase/client'
import { errorMessage } from '../../lib/utils'
import { UserEditor } from './UserEditor'
import { TerminalEditor } from '../terminals/TerminalEditor'
import { ScheduleEditor } from '../schedules/ScheduleEditor'
import { RouteReview } from './RouteReview'
export const entityNames: Record<Entity, string> = {
  profiles: 'user',
  terminals: 'terminal',
  buses: 'bus',
  routes: 'route',
  trips: 'schedule',
}
export type RecordData = Record<string, string | number | boolean | null | undefined>
interface Props {
  entity: Entity
  record?: RecordData
  data: Operations
  onClose: () => void
  onSaved: () => Promise<void>
  roleOnly?: boolean
}
export function EntityEditor(props: Props) {
  if (props.entity === 'profiles') {
    const profile = props.data.profiles.find((p) => p.id === props.record?.id)
    return profile ? (
      <UserEditor
        profile={profile}
        roleOnly={props.roleOnly}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    ) : null
  }
  if (props.entity === 'terminals')
    return (
      <TerminalEditor
        terminal={props.data.terminals.find((t) => t.id === props.record?.id)}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    )
  if (props.entity === 'trips') return <ScheduleEditor {...props} />
  return <RegistryEditor {...props} />
}
function RegistryEditor({ entity, record, data, onClose, onSaved }: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [path, setPath] = useState<Coordinate[] | null>(
      data.routes.find((r) => r.id === record?.id)?.road_path ?? null,
    )
  const route = data.routes.find((r) => r.id === record?.id)
  async function save(form: HTMLFormElement) {
    setBusy(true)
    setError('')
    try {
      const values: Record<string, unknown> = Object.fromEntries(new FormData(form))
      if (entity === 'routes') {
        values.is_approved = values.is_approved === 'on'
        values.road_path = path
      }
      await rpc('admin_save', { p_entity: entity, p_id: record?.id ?? null, p_data: values })
      await onSaved()
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={`${record ? 'Edit' : 'Add'} ${entityNames[entity]}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save(e.currentTarget)
        }}
      >
        {entity === 'buses' ? (
          <>
            <label className="field">
              <span>Bus plate number</span>
              <input
                name="plate_number"
                required
                maxLength={30}
                defaultValue={String(record?.plate_number ?? '')}
              />
            </label>
            <label className="field">
              <span>Bus name / identifier</span>
              <input
                name="name"
                required
                maxLength={160}
                defaultValue={String(record?.name ?? '')}
              />
            </label>
            <label className="field">
              <span>Passenger capacity</span>
              <input
                name="capacity"
                required
                type="number"
                min={1}
                max={200}
                defaultValue={String(record?.capacity ?? '')}
              />
            </label>
            <label className="field">
              <span>Assigned home terminal</span>
              <select
                name="home_terminal_id"
                required
                defaultValue={String(record?.home_terminal_id ?? '')}
              >
                <option value="">Choose registered terminal</option>
                {data.terminals
                  .filter((t) => t.status === 'active' && !t.archived_at)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              <span>Status</span>
              <select name="status" defaultValue={String(record?.status ?? 'active')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          </>
        ) : (
          <>
            <p>{route?.route_name}</p>
            <p>Review the actual service roads between the registered terminals.</p>
            <RouteReview route={route} path={path} onPath={setPath} />
          </>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <div className="modal-actions">
          <button type="button" className="button button-outline" onClick={onClose}>
            Cancel
          </button>
          <button className="button button-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
