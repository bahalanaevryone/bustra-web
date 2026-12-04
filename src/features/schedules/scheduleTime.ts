// Explicit Philippine time conversion, independent of the computer/browser timezone.
export const toPhtInput = (value: unknown) =>
  value ? new Date(Date.parse(String(value)) + 8 * 3600000).toISOString().slice(0, 16) : ''
export function fromPhtInput(value: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value))
    throw new Error('Enter a valid Philippine date and time.')
  const date = new Date(value + ':00+08:00')
  if (!Number.isFinite(date.getTime()) || toPhtInput(date.toISOString()) !== value)
    throw new Error('Enter a valid Philippine date and time.')
  return date.toISOString()
}
