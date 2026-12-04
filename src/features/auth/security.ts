import { z } from 'zod'
export const emailSchema = z.string().trim().max(254).pipe(z.email('Enter a valid email address.'))
export const passwordRules =
  'Use 12–128 characters with uppercase and lowercase letters, a number and a symbol. Spaces and strong passphrases are welcome.'
const symbols = /[!@#$%^&*()_+\-=\[\]{};'":\\|<>?,./`~]/
const common = /^(password|qwerty|letmein|welcome|admin|bustra|123456)/i
export const passwordSchema = z
  .string()
  .min(12, 'Use at least 12 characters.')
  .max(128, 'Use at most 128 characters.')
  .refine(
    (v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /[0-9]/.test(v) && symbols.test(v),
    'Include uppercase and lowercase letters, a number and a symbol.',
  )
  .refine(
    (v) => !common.test(v) && !/(.)\1{5}/.test(v),
    'Choose a less predictable password or a strong passphrase.',
  )
export function passwordStrength(value: string) {
  if (!value) return { score: 0, label: 'Enter a password' }
  if (!passwordSchema.safeParse(value).success) return { score: 1, label: 'Needs improvement' }
  return value.length >= 20
    ? { score: 3, label: 'Long passphrase' }
    : { score: 2, label: 'Meets requirements' }
}
export const confirmationMessage =
  'Registration request submitted. Sign in to continue. If this email already has an account, its existing password has not changed. For a new unverified account, email verification follows your login details.'
