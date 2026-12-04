import { createHmac, timingSafeEqual } from 'node:crypto'

export function verifyTripAlertSignature(secret: string, signature: string, text: string, now = Date.now()): { nonce: string; at: string } | null {
  if (secret.length < 32 || text.length > 1024 || !/^[0-9a-f]{64}$/.test(signature)) return null
  try {
    const body = JSON.parse(text)
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['nonce', 'timestamp'].includes(k)) || typeof body.nonce !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.nonce) || !Number.isSafeInteger(body.timestamp)) return null
    const age = now - body.timestamp * 1000
    if (age < -5000 || age > 90000) return null
    const calculated = createHmac('sha256', secret).update(text).digest('hex')
    if (!timingSafeEqual(new TextEncoder().encode(signature), new TextEncoder().encode(calculated))) return null
    return { nonce: body.nonce, at: new Date(body.timestamp * 1000).toISOString() }
  } catch { return null }
}
