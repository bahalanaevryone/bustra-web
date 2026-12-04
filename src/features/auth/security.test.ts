import { describe, expect, it } from 'vitest'
import { emailSchema, passwordSchema, passwordStrength } from './security'
describe('registration security', () => {
  it('normalizes surrounding whitespace and rejects malformed email addresses', () => {
    expect(emailSchema.parse('  rider@example.com  ')).toBe('rider@example.com')
    for (const value of [
      '',
      'rider',
      'rider@',
      'a b@example.com',
      'rider@example',
      'rider@@example.com',
    ])
      expect(emailSchema.safeParse(value).success).toBe(false)
  })
  it('requires 12 characters and each configured character group while accepting passphrases', () => {
    for (const value of [
      'Short1!',
      'longwithoutdigits!',
      'Alllettersand123',
      'Password123456!',
      'AAAAAA12345!',
    ])
      expect(passwordSchema.safeParse(value).success).toBe(false)
    expect(passwordSchema.safeParse('Morning bus arrives at 7!').success).toBe(true)
    expect(passwordStrength('Morning bus arrives at 7!').score).toBe(3)
  })
})
