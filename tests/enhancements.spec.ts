import { expect, test } from '@playwright/test'
import { mockSystem, ids, noOverflow } from './fixtures/terminalSystem'

test('Floating arrival assistant selects actual terminal/bus data, minimizes and stays responsive', async ({
  page,
}, info) => {
  const { calls } = await mockSystem(page)
  await page.goto('/terminals')
  const launcher = page.getByRole('button', { name: 'Open arrival assistant', exact: true })
  await launcher.click()
  const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
  await panel.getByLabel('Arrival terminal').selectOption(ids.b)
  await panel.getByLabel('Approaching bus').selectOption(ids.trip)
  await expect(panel).toContainText('Destination: Fixture Beta Terminal')
  await expect(panel).toContainText('Approximate Arrival')
  await expect(panel).toContainText('Expected arrival:')
  await expect(panel).toContainText('Remaining: 8 minutes')
  await expect(panel).toContainText('Last GPS update:')
  for (const call of calls.filter((c) => c.name === 'predict-eta'))
    expect(call.body).toEqual({ trip_id: ids.trip })
  await noOverflow(page)
  await panel.screenshot({ path: `.artifacts/floating-arrival-${info.project.name}.png` })
  await panel.getByRole('button', { name: 'Minimize arrival assistant', exact: true }).click()
  await expect(panel).toHaveCount(0)
  await launcher.click()
  await expect(panel).toContainText('Approximate Arrival')
  await panel.getByRole('button', { name: 'Close arrival assistant' }).click()
  await launcher.click()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
})

test('Floating assistant reports no approaching buses and stale GPS without invented predictions', async ({
  page,
}) => {
  const { records } = await mockSystem(page)
  records.locations[0].updated_at = new Date(Date.now() - 120000).toISOString()
  await page.goto('/map')
  await page.getByRole('button', { name: 'Open arrival assistant' }).click()
  const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
  await panel.getByLabel('Arrival terminal').selectOption(ids.a)
  await expect(panel).toContainText('No active buses')
  await panel.getByLabel('Arrival terminal').selectOption(ids.b)
  await panel.getByLabel('Approaching bus').selectOption(ids.trip)
  await expect(panel).toContainText('Arrival Estimate Unavailable')
  await expect(panel).toContainText('outdated')
  await expect(panel).not.toContainText('Expected arrival:')
})

test('Employee cancellation confirms, persists one history record and supports search/date/details', async ({
  page,
}) => {
  const { records, calls } = await mockSystem(page, 'employee')
  records.trips[0].status = 'scheduled'
  records.trips[0].departure_at = new Date(Date.now() + 3600000).toISOString()
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(records.trips[0].departure_at))
  await page.goto('/employee?tab=trips')
  await page.getByRole('button', { name: 'Cancel schedule FIXTURE 001', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('preserved')
  expect(calls.some((c) => c.name === 'cancel_schedule')).toBe(false)
  await page.getByRole('button', { name: 'Keep schedule', exact: true }).click()
  await page.getByRole('button', { name: 'Cancel schedule FIXTURE 001', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('cell', { name: 'Cancelled', exact: true })).toBeVisible()
  expect(records.trips).toHaveLength(1)
  await page.getByLabel('Search trips').fill('missing fixture')
  await expect(page.getByText('No schedule history found')).toBeVisible()
  await page.getByLabel('Search trips').fill('FIXTURE 001')
  await page.getByLabel('Departure date (PHT)').fill(day)
  await expect(page.getByRole('cell', { name: 'Cancelled', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'View schedule FIXTURE 001' }).click()
  await expect(page.getByRole('dialog')).toContainText('Fixture Beta Terminal')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.reload()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'Cancelled', exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Cancel schedule FIXTURE 001' })).toHaveCount(0)
  await noOverflow(page)
})

test('Active schedule records have details and no cancellation action', async ({ page }) => {
  await mockSystem(page, 'employee')
  await page.goto('/employee?tab=trips')
  await page
    .getByRole('group', { name: 'Schedule views' })
    .getByRole('button', { name: 'Active Trips', exact: true })
    .click()
  await expect(page.getByRole('button', { name: 'Cancel schedule FIXTURE 001' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'View schedule FIXTURE 001' })).toBeVisible()
})

test('Registration validates email/password and submits confirmation without automatic login', async ({
  page,
}) => {
  await mockSystem(page)
  let submitted: any
  await page.route('**/auth/v1/signup*', (r) => {
    submitted = r.request().postDataJSON()
    return r.fulfill({
      json: {
        user: { id: ids.user, email: 'fixture@example.invalid', identities: [] },
        session: null,
      },
    })
  })
  await page.goto('/register')
  await page.getByLabel('First name', { exact: true }).fill('Fixture')
  await page.getByLabel('Last name', { exact: true }).fill('Rider')
  await page.getByLabel('Email address', { exact: true }).fill('bad email')
  await page.getByLabel('Password', { exact: true }).fill('An early journey 2026!')
  await page.getByLabel('Confirm password', { exact: true }).fill('An early journey 2026!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('valid email')
  await page.getByLabel('Email address', { exact: true }).fill('  fixture@example.invalid  ')
  await page.getByLabel('Password', { exact: true }).fill('twelveletterslong')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('uppercase')
  await page.getByLabel('Password', { exact: true }).fill('An early journey 2026!')
  await page.getByLabel('Confirm password', { exact: true }).fill('Different phrase 2026!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('do not match')
  await page.getByLabel('Confirm password', { exact: true }).fill('An early journey 2026!')
  await page.getByRole('button', { name: 'Show password', exact: true }).click()
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await page.waitForURL(/\/login\?registered=1/)
  await expect(page.getByText('Registration submitted!', { exact: false })).toBeVisible()
  expect(submitted.email).toBe('fixture@example.invalid')
  expect(submitted.data).toEqual({ first_name: 'Fixture', last_name: 'Rider' })
  expect(submitted).not.toHaveProperty('role')
  await expect(page.getByRole('button', { name: /Resend available in/ })).toBeDisabled()
})

test('Unconfirmed login is denied and confirmation resend enforces a cooldown', async ({
  page,
}) => {
  await mockSystem(page)
  await page.route('**/auth/v1/token*', (r) =>
    r.fulfill({
      status: 400,
      headers: {
        'X-Supabase-Api-Version': '2024-01-01',
        'Access-Control-Expose-Headers': 'X-Supabase-Api-Version',
      },
      json: {
        code: 'email_not_confirmed',
        error_code: 'email_not_confirmed',
        msg: 'Email not confirmed',
      },
    }),
  )
  let resends = 0
  await page.route('**/auth/v1/resend*', (r) => {
    resends++
    return r.fulfill({ json: {} })
  })
  await page.goto('/login')
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('Fixture passphrase 2026!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Confirm your email')
  await page.getByLabel('Confirmation email address').fill('fixture@example.invalid')
  await page.getByRole('button', { name: 'Resend confirmation email', exact: true }).click()
  await expect(page.getByRole('button', { name: /Resend available in/ })).toBeDisabled()
  expect(resends).toBe(1)
  await page.reload()
  await page.getByRole('button', { name: 'Need a confirmation email?' }).click()
  await expect(page.getByRole('button', { name: /Resend available in/ })).toBeDisabled()
})

test('Expired confirmation links are explained and unverified cached sessions cannot open profiles', async ({
  page,
}) => {
  await mockSystem(page, 'user', { verified: false })
  await page.goto('/account')
  await page.waitForURL(/\/login/)
  await page.goto('/auth/confirm#error=access_denied&error_code=otp_expired')
  await expect(page.getByRole('alert')).toContainText('invalid or has expired')
  await expect(page.getByRole('link', { name: 'Resend confirmation email' })).toBeVisible()
})

test('A server-verified confirmation returns to login after signing the confirmation session out', async ({
  page,
}) => {
  await mockSystem(page, 'user')
  await page.goto('/auth/confirm')
  await page.waitForURL(/\/login\?confirmed=1/)
  await expect(page.getByText('Email confirmed. Sign in to continue.')).toBeVisible()
})
