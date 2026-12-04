import { describe, expect, it } from 'vitest'
import { createHmac } from 'node:crypto'
import { verifyTripAlertSignature } from '../../../supabase/functions/_shared/trip-alert-auth'
import {
  qualifiesForEstimateAlert,
  tripAlertMessage,
} from '../../../supabase/functions/_shared/trip-alerts'
import type { TripAlertMail } from '../../../supabase/functions/_shared/trip-alerts'
describe('Trip email alerts', () => {
  it('authenticates the exact scheduled body and rejects forged, expired or future requests', () => {
    const secret = 'ISOLATED-SOFTWARE-FIXTURE-SECRET-ONLY'
    const now = 1800000000000
    const body = JSON.stringify({
      nonce: '00000000-0000-4000-8000-000000000099',
      timestamp: now / 1000,
    })
    const sign = (text: string) => createHmac('sha256', secret).update(text).digest('hex')
    expect(verifyTripAlertSignature(secret, sign(body), body, now)?.nonce).toContain('0099')
    expect(verifyTripAlertSignature(secret, sign(body), body + ' ', now)).toBeNull()
    expect(verifyTripAlertSignature(secret, sign(body), body, now + 91000)).toBeNull()
    expect(verifyTripAlertSignature(secret, sign(body), body, now - 6000)).toBeNull()
    const extra = body.replace('"timestamp"', '"recipient":"forged@example.invalid","timestamp"')
    expect(verifyTripAlertSignature(secret, sign(extra), extra, now)).toBeNull()
    expect(verifyTripAlertSignature('short', sign(body), body, now)).toBeNull()
  })
  const now = Date.now()
  const valid = {
    status: 'ok',
    source: 'approximate',
    minutes: 8,
    location_updated_at: new Date(now).toISOString(),
  }
  it('accepts only valid fresh routing or evaluated AI estimates', () => {
    expect(qualifiesForEstimateAlert(valid, now)).toBe(true)
    expect(qualifiesForEstimateAlert({ ...valid, source: 'ai' }, now)).toBe(true)
    for (const bad of [
      { status: 'bus_off_route' },
      { source: 'unavailable' },
      { minutes: null },
      { minutes: NaN },
      { minutes: -1 },
      { location_updated_at: new Date(now - 91000).toISOString() },
      { location_updated_at: new Date(now + 6000).toISOString() },
    ])
      expect(qualifiesForEstimateAlert({ ...valid, ...bad }, now)).toBe(false)
  })
  const mail = {
    kind: 'near',
    payload: {
      minutes: 8,
      source: 'routing',
      fix_at: '2026-12-04T10:00:00Z',
      expected_at: '2026-12-04T10:08:00Z',
    },
    bus: 'SOFTWARE FIXTURE',
    terminal: 'Test terminal',
    scheduled_arrival_at: '2026-12-04T10:10:00Z',
    created_at: '2026-12-04T10:00:00Z',
  } as TripAlertMail
  it('labels routing honestly and includes context and unsubscribe', () => {
    const result = tripAlertMessage(mail, 'https://example.invalid/unsubscribe')
    expect(result.text).toContain('Approximate routing')
    expect(result.text).toContain('not a verified arrival')
    expect(result.text).toContain('PHT')
    expect(result.text).toContain('https://example.invalid/unsubscribe')
    expect(result.subject).not.toContain('AI')
  })
  it('distinguishes verified arrival, published delay, estimated delay and cancellation', () => {
    expect(
      tripAlertMessage(
        { ...mail, kind: 'arrived', payload: { actual_arrival_at: '2026-12-04T10:10:00Z' } },
        '',
      ).text,
    ).toContain('Arrival was verified')
    expect(
      tripAlertMessage({ ...mail, kind: 'delayed', payload: { reason: 'published_status' } }, '')
        .text,
    ).toContain('new arrival time is not yet confirmed')
    expect(tripAlertMessage({ ...mail, kind: 'delayed' }, '').text).toContain('more than 5 minutes')
    expect(tripAlertMessage({ ...mail, kind: 'cancelled' }, '').text).toContain(
      'status is cancelled',
    )
  })
})
