import { expect, test } from '@playwright/test'
import { mockSystem, ids, noOverflow } from './fixtures/terminalSystem'

test('Reset requests trim email, use the recovery redirect and keep a cooldown after refresh', async ({
  page,
}) => {
  await mockSystem(page)
  let requests = 0
  await page.route('**/auth/v1/recover*', (r) => {
    requests++
    expect(r.request().postDataJSON().email).toBe('fixture@example.invalid')
    expect(new URL(r.request().url()).searchParams.get('redirect_to')).toMatch(/\/update-password$/)
    return r.fulfill({ json: {} })
  })
  await page.goto('/reset-password')
  await page.getByLabel('Email address', { exact: true }).fill('  fixture@example.invalid  ')
  await page.getByRole('button', { name: 'Send reset link', exact: true }).click()
  await expect(page.getByText('Reset request accepted.', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: /Request another link in/ })).toBeDisabled()
  expect(requests).toBe(1)
  await page.reload()
  await expect(page.getByRole('button', { name: /Request another link in/ })).toBeDisabled()
  expect(requests).toBe(1)
  await noOverflow(page)
})

test('Expired or missing reset sessions show a fresh-link action and no password form', async ({
  page,
}) => {
  await mockSystem(page)
  for (const path of [
    '/update-password#error=access_denied&error_code=otp_expired',
    '/update-password',
  ]) {
    await page.goto(path)
    await expect(page.getByRole('alert')).toContainText('invalid or has expired')
    await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  }
  await page.getByRole('link', { name: 'request a new reset link', exact: true }).click()
  await page.waitForURL(/\/reset-password$/)
  await expect(page.getByRole('button', { name: 'Send reset link', exact: true })).toBeVisible()
})

test('A valid reset session requires strong matching passwords and finishes at sign-in guidance', async ({
  page,
}) => {
  await mockSystem(page, 'user')
  let writes = 0
  await page.route('**/auth/v1/user', (r) => {
    if (r.request().method() !== 'PUT') return r.fallback()
    writes++
    const body = r.request().postDataJSON()
    expect(body).toMatchObject({ password: 'A new private journey 2026!' })
    expect(body).not.toHaveProperty('role')
    expect(body).not.toHaveProperty('data')
    return r.fulfill({
      json: {
        id: ids.user,
        email: 'fixture@example.invalid',
        email_confirmed_at: new Date().toISOString(),
        app_metadata: { provider: 'email' },
        user_metadata: {},
      },
    })
  })
  await page.goto('/update-password')
  await page.getByLabel('Password', { exact: true }).fill('twelveletterslong')
  await page.getByLabel('Confirm password', { exact: true }).fill('twelveletterslong')
  await page.getByRole('button', { name: 'Update password', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('uppercase')
  await page.getByLabel('Password', { exact: true }).fill('A new private journey 2026!')
  await page.getByLabel('Confirm password', { exact: true }).fill('Another private phrase 2026!')
  await page.getByRole('button', { name: 'Update password', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('do not match')
  await page.getByLabel('Confirm password', { exact: true }).fill('A new private journey 2026!')
  await page.getByRole('button', { name: 'Update password', exact: true }).click()
  await expect(
    page.getByText('Password updated. You can now sign in with your new password.'),
  ).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0)
  expect(writes).toBe(1)
  await noOverflow(page)
})

test('SMTP failure is explained without claiming that a reset email was sent', async ({ page }) => {
  await mockSystem(page)
  await page.route('**/auth/v1/recover*', (r) =>
    r.fulfill({ status: 500, json: { message: 'Software fixture mail delivery failure' } }),
  )
  await page.goto('/reset-password')
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByRole('button', { name: 'Send reset link', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('could not be completed')
  await expect(page.getByText('Reset request accepted.', { exact: false })).toHaveCount(0)
})
