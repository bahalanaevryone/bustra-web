import { expect, it } from 'vitest'
import { toPhtInput, fromPhtInput } from './scheduleTime'
it('converts Philippine schedule input independently of the device timezone', () => {
  expect(fromPhtInput('2026-12-04T08:30')).toBe('2026-12-04T00:30:00.000Z')
  expect(toPhtInput('2026-12-04T00:30:00Z')).toBe('2026-12-04T08:30')
  expect(toPhtInput('')).toBe('')
})
it('rejects invalid or normalized dates rather than silently changing a schedule', () => {
  for (const value of ['invalid', '2026-02-30T08:00', '2026-12-04T25:00', '2026-12-04T08:00Z'])
    expect(() => fromPhtInput(value)).toThrow()
})
