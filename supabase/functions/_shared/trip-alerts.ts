export interface TripAlertMail {
  id: string
  lease_id: string
  kind: 'near' | 'arrived' | 'delayed' | 'cancelled'
  payload: { minutes?: number; source?: string; fix_at?: string; expected_at?: string; actual_arrival_at?: string; reason?: string }
  created_at: string
  subscription_id: string
  unsubscribe_token: string
  email: string
  trip_id: string
  bus: string
  terminal: string
  scheduled_arrival_at: string
}
const stamp = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) + ' PHT' : 'unavailable'
export function qualifiesForEstimateAlert(result: Record<string, unknown>, now = Date.now()) {
  const age = now - Date.parse(String(result.location_updated_at))
  return result.status === 'ok' && ['approximate', 'ai'].includes(String(result.source)) && typeof result.minutes === 'number' && Number.isFinite(result.minutes) && result.minutes >= 0 && result.minutes <= 1440 && age >= -5000 && age <= 90000
}
export function tripAlertMessage(mail: TripAlertMail, unsubscribeUrl: string) {
  const subject = { near: 'Your bus is approaching', arrived: 'Your bus has arrived', delayed: 'Your bus has a delay update', cancelled: 'Your trip was cancelled' }[mail.kind]
  const detail = mail.kind === 'arrived'
    ? `Arrival was verified at ${stamp(mail.payload.actual_arrival_at)}.`
    : mail.kind === 'cancelled' ? 'The published trip status is cancelled. Please check the latest schedules for another trip.'
    : mail.kind === 'delayed' && mail.payload.reason === 'published_status' ? 'An authorized staff member marked this trip as delayed. A new arrival time is not yet confirmed.'
    : `${mail.payload.source === 'ai' ? 'AI-predicted' : 'Approximate routing'} arrival: ${stamp(mail.payload.expected_at)} (about ${Math.ceil(mail.payload.minutes ?? 0)} minutes from the GPS update at ${stamp(mail.payload.fix_at)}).${mail.kind === 'delayed' ? ' This estimate is more than 5 minutes later than the scheduled arrival.' : ''} This is an estimate, not a verified arrival.`
  const text = `BUSTRA trip update\n\nBus: ${mail.bus}\nDestination: ${mail.terminal}\nScheduled arrival: ${stamp(mail.scheduled_arrival_at)}\n\n${detail}\n\nUpdate recorded: ${stamp(mail.created_at)}. Conditions may have changed.\nView current trip information: https://bahalanaevryone.github.io/bustra-web/map\n\nYou requested email updates for this trip. Turn them off: ${unsubscribeUrl}\nBUSTRA sends at most one update of each type per subscription. These alerts do not create AI training observations.`
  return { subject: `BUSTRA: ${subject}`, text }
}
