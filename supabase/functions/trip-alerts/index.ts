import { createClient } from 'npm:@supabase/supabase-js@2.99.0'
import nodemailer from 'npm:nodemailer@10.6.3'
import { timingSafeEqual } from 'node:crypto'
import { qualifiesForEstimateAlert, tripAlertMessage } from '../_shared/trip-alerts.ts'
import type { TripAlertMail } from '../_shared/trip-alerts.ts'

const url = Deno.env.get('SUPABASE_URL')!
const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const response = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await service.rpc(name, args)
  if (error) throw new Error('Database operation failed')
  return data as T
}
function authorized(req: Request) {
  const expected = Deno.env.get('TRIP_ALERT_WORKER_TOKEN') ?? ''
  const actual = req.headers.get('x-bustra-worker-key') ?? ''
  const a = new TextEncoder().encode(actual), b = new TextEncoder().encode(expected)
  return b.length >= 32 && a.length === b.length && timingSafeEqual(a, b)
}
const page = (text: string, form = '') => new Response(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><title>BUSTRA email updates</title><body style="font:16px system-ui;max-width:520px;margin:60px auto;padding:24px"><h1>BUSTRA email updates</h1><p>${text}</p>${form}<p><a href="https://bahalanaevryone.github.io/bustra-web/">Open BUSTRA</a></p></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" } })
Deno.serve(async (req) => {
  const requestUrl = new URL(req.url)
  // GET does not unsubscribe: email security scanners commonly visit links.
  if (requestUrl.searchParams.get('action') === 'unsubscribe') {
    const id = requestUrl.searchParams.get('id') ?? '', token = requestUrl.searchParams.get('token') ?? ''
    if (!uuid.test(id) || !uuid.test(token)) return page('This unsubscribe link is invalid. You can also turn off alerts in the BUSTRA chat.')
    if (req.method === 'GET') return page('Turn off email updates for this trip?', '<form method="post"><button type="submit" style="padding:12px">Turn off trip emails</button></form>')
    if (req.method !== 'POST') return response({ error: 'Use GET or POST.' }, 405)
    try { const stopped = await rpc<boolean>('unsubscribe_trip_alert', { p_id: id, p_token: token }); return page(stopped ? 'Email updates are now off for this trip.' : 'This link has expired or has already been used. Manage alerts in BUSTRA if needed.') } catch { return page('Unable to change alerts right now. Please try again.') }
  }
  if (req.method !== 'POST') return response({ error: 'Use POST.' }, 405)
  if (!authorized(req)) return response({ error: 'Worker authorization required.' }, 401)
  try {
    const host = Deno.env.get('TRIP_SMTP_HOST'), user = Deno.env.get('TRIP_SMTP_USER'), pass = Deno.env.get('TRIP_SMTP_PASS'), from = Deno.env.get('TRIP_SMTP_FROM')
    if (!host || !user || !pass || !from) {
      await rpc('set_trip_alert_delivery', { p_ready: false, p_code: 'smtp_not_configured' })
      return response({ error: 'Notification mail is not configured.' }, 503)
    }
    const port = Number(Deno.env.get('TRIP_SMTP_PORT') ?? 587)
    const transport = nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: true, authMethod: 'LOGIN', auth: { user, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000, logger: false, debug: false, disableFileAccess: true, disableUrlAccess: true })
    try { await transport.verify(); await rpc('set_trip_alert_delivery', { p_ready: true }) }
    catch (e) {
      const failure = e as { code?: string; responseCode?: number; command?: string }
      const category = /^[A-Z_]+$/.test(failure.code ?? '') ? failure.code : 'smtp_error'
      await rpc('set_trip_alert_delivery', { p_ready: false, p_code: category })
      transport.close()
      return response({ configured: true, smtp_verified: false, category, smtp_status: failure.responseCode ?? null, command: /^[A-Z ]{1,20}$/.test(failure.command ?? '') ? failure.command : null })
    }
    if (requestUrl.searchParams.get('action') === 'verify-smtp') {
      transport.close()
      return response({ configured: true, smtp_verified: true })
    }
    if (requestUrl.searchParams.get('action') === 'send-test') {
      // Operator-only test, with an explicitly authorized server-configured recipient.
      // No fabricated trip, arrival, outbox or training record is created.
      const recipient = Deno.env.get('TRIP_ALERT_TEST_RECIPIENT')?.trim()
      if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) return response({ error: 'No authorized test recipient is configured.' }, 409)
      const result = await transport.sendMail({ from: { name: 'BUSTRA Trip Updates', address: from }, to: recipient, subject: 'BUSTRA: Trip email delivery test', text: 'This is the email delivery test you authorized for BUSTRA trip updates. It does not report an actual bus arrival, delay or cancellation. No trip, arrival or AI training record was created.\n\nAfter you follow a trip in the BUSTRA chat, you can receive near-arrival, verified arrival, delay and cancellation updates.\nhttps://bahalanaevryone.github.io/bustra-web/map', headers: { 'Auto-Submitted': 'auto-generated' } })
      transport.close()
      return response({ test: true, accepted: result.accepted?.length === 1, production_trip_records_created: 0 })
    }
    const candidates = await rpc<{ trip_id: string }[]>('trip_alert_candidates')
    // Bounded network concurrency. ETA retains the same route/GPS checks as public cards.
    let evaluated = 0
    for (let i = 0; i < candidates.length; i += 10) {
      await Promise.allSettled(candidates.slice(i, i + 10).map(async (candidate) => {
        const prediction = await fetch(`${url}/functions/v1/predict-eta`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: Deno.env.get('SUPABASE_ANON_KEY')! }, body: JSON.stringify({ trip_id: candidate.trip_id }), signal: AbortSignal.timeout(15000) })
        if (!prediction.ok) return
        const result = await prediction.json()
        if (!qualifiesForEstimateAlert(result)) return
        await rpc('queue_trip_estimate_alert', { p_trip: candidate.trip_id, p_fix: result.location_updated_at, p_minutes: result.minutes, p_source: result.source === 'ai' ? 'ai' : 'routing' })
        evaluated++
      }))
    }
    const rows = await rpc<TripAlertMail[]>('claim_trip_alerts', { p_limit: 10 })
    let accepted = 0, failed = 0
    for (let i = 0; i < rows.length; i += 5) {
      await Promise.all(rows.slice(i, i + 5).map(async (mail) => {
        const unsubscribe = `${url}/functions/v1/trip-alerts?action=unsubscribe&id=${mail.subscription_id}&token=${mail.unsubscribe_token}`
        let delivered = false, code: string | null = null
        try {
          const sent = await transport.sendMail({ from: { name: 'BUSTRA Trip Updates', address: from }, to: mail.email, ...tripAlertMessage(mail, unsubscribe), messageId: `<${mail.id}@bustra.invalid>`, headers: { 'List-Unsubscribe': `<${unsubscribe}>`, 'Auto-Submitted': 'auto-generated' } })
          delivered = sent.accepted?.length === 1
          if (!delivered) code = 'recipient_not_accepted'
        } catch (e) {
          // Record only a sanitized category; SMTP errors may contain addresses/secrets.
          const raw = e && typeof e === 'object' && 'code' in e ? String(e.code) : ''
          code = ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'EENVELOPE', 'EMESSAGE'].includes(raw) ? raw : 'smtp_delivery_error'
        }
        await rpc('finish_trip_alert', { p_id: mail.id, p_lease: mail.lease_id, p_success: delivered, p_code: code })
        if (delivered) accepted++; else failed++
      }))
    }
    transport.close()
    return response({ evaluated, claimed: rows.length, accepted, failed })
  } catch { return response({ error: 'Trip alert processing failed. Check server configuration and private delivery status.' }, 503) }
})
