import { expect, test } from '@playwright/test'
import { ids, mockSystem, noOverflow } from './fixtures/terminalSystem'

// Only intercepted Auth responses accept these software fixture tokens.
function confirmationFragment(role: 'user' | 'employee' | 'admin') {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: ids[role], aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.fixture`
  return `#access_token=${token}&refresh_token=fixture-refresh&expires_in=3600&token_type=bearer&type=signup`
}

for (const response of ['obfuscated', 'already_exists'] as const) {
  test(`Repeated registration (${response}) preserves credentials and guides the user to recovery`, async ({
    page,
  }) => {
    await mockSystem(page)
    let passwordWrites = 0,
      verificationRequests = 0
    await page.route('**/auth/v1/user', (r) => {
      if (r.request().method() === 'PUT') passwordWrites++
      return r.fallback()
    })
    await page.route('**/auth/v1/signup*', (r) =>
      response === 'obfuscated'
        ? r.fulfill({
            json: {
              user: {
                id: '00000000-0000-4000-8000-000000000003',
                email: 'fixture@example.invalid',
                identities: [],
              },
              session: null,
            },
          })
        : r.fulfill({
            status: 400,
            json: { error_code: 'user_already_exists', msg: 'User already registered' },
          }),
    )
    await page.route('**/auth/v1/token*', (r) =>
      r.fulfill({
        status: 400,
        json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' },
      }),
    )
    await page.route('**/auth/v1/resend*', (r) => {
      verificationRequests++
      return r.fulfill({ json: {} })
    })
    await page.goto('/register')
    await page.getByLabel('First name', { exact: true }).fill('Fixture')
    await page.getByLabel('Last name', { exact: true }).fill('Rider')
    await page.getByLabel('Email address', { exact: true }).fill('  fixture@example.invalid  ')
    await page.getByLabel('Password', { exact: true }).fill('Fixture new passphrase 2026!')
    await page.getByLabel('Confirm password', { exact: true }).fill('Fixture new passphrase 2026!')
    await page.getByRole('button', { name: 'Register', exact: true }).click()
    await page.waitForURL(/\/login\?registered=1/)
    await expect(page.getByText('Registration request submitted.', { exact: false })).toContainText(
      'existing password has not changed',
    )
    await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(
      'fixture@example.invalid',
    )
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue('')
    await page.getByLabel('Password', { exact: true }).fill('Fixture new passphrase 2026!')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText(
      'registering again does not change its password',
    )
    await page.getByRole('link', { name: 'Reset password to regain access', exact: true }).click()
    await page.waitForURL(/\/reset-password$/)
    await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(
      'fixture@example.invalid',
    )
    expect(passwordWrites).toBe(0)
    expect(verificationRequests).toBe(0)
  })
}

test('Login has no separate confirmation form and direct verification visits return to Login', async ({
  page,
}) => {
  await mockSystem(page)
  await page.goto('/login?confirmation=required')
  await expect(page.getByRole('heading', { name: 'Sign in to BUSTRA' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Need a confirmation email?' })).toHaveCount(0)
  await expect(page.getByLabel('Confirmation email address')).toHaveCount(0)
  await page.goto('/verify-email')
  await page.waitForURL(/\/login$/)
  await noOverflow(page)
})

test('Incorrect credentials do not request a verification email or enter protected pages', async ({
  page,
}) => {
  await mockSystem(page)
  let resends = 0
  await page.route('**/auth/v1/token*', (r) =>
    r.fulfill({
      status: 400,
      json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' },
    }),
  )
  await page.route('**/auth/v1/resend*', (r) => {
    resends++
    return r.fulfill({ json: {} })
  })
  await page.goto('/login')
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('Fixture wrong password 2026!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Unable to sign in')
  await expect(page).toHaveURL(/\/login$/)
  expect(resends).toBe(0)
})

test('The verification step sends one real Auth request format and never stores the password in navigation state', async ({
  page,
}, info) => {
  await mockSystem(page)
  let resends = 0
  const password = 'Fixture private passphrase 2026!'
  await page.route('**/auth/v1/token*', (r) =>
    r.fulfill({
      status: 400,
      json: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' },
    }),
  )
  await page.route('**/auth/v1/resend*', (r) => {
    resends++
    const body = r.request().postDataJSON()
    expect(body.type).toBe('signup')
    expect(body.email).toBe('fixture@example.invalid')
    expect(new URL(r.request().url()).searchParams.get('redirect_to')).toMatch(
      /\/auth\/confirm\?flow=login$/,
    )
    expect(body).not.toHaveProperty('password')
    return r.fulfill({ json: {} })
  })
  await page.goto('/login')
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(/\/verify-email$/)
  await expect(page.getByText('Verification request accepted.', { exact: false })).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(password)
  expect(page.url()).not.toContain('fixture@example.invalid')
  expect(resends).toBe(1)
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await noOverflow(page)
  await page.screenshot({
    path: `.artifacts/post-login-verification-${info.project.name}.png`,
    fullPage: true,
  })
})

test('Verification delivery errors remain visible and do not claim an email was sent', async ({
  page,
}) => {
  await mockSystem(page)
  await page.route('**/auth/v1/token*', (r) =>
    r.fulfill({
      status: 400,
      json: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' },
    }),
  )
  await page.route('**/auth/v1/resend*', (r) =>
    r.fulfill({
      status: 429,
      json: { error_code: 'over_email_send_rate_limit', msg: 'Too many requests' },
    }),
  )
  await page.goto('/login')
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('Fixture private passphrase 2026!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(/\/verify-email$/)
  await expect(page.getByRole('alert')).toContainText('Too many verification requests')
  await expect(page.getByText('Verification request accepted.', { exact: false })).toHaveCount(0)
})

test('A just-registered account can use its initial verification email during the login cooldown', async ({
  page,
}) => {
  await mockSystem(page)
  let resends = 0
  await page.route('**/auth/v1/signup*', (r) => {
    expect(new URL(r.request().url()).searchParams.get('redirect_to')).toMatch(
      /\/auth\/confirm\?flow=login$/,
    )
    return r.fulfill({
      json: {
        user: {
          id: '00000000-0000-4000-8000-000000000003',
          email: 'fixture@example.invalid',
          identities: [],
        },
        session: null,
      },
    })
  })
  await page.route('**/auth/v1/token*', (r) =>
    r.fulfill({
      status: 400,
      json: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' },
    }),
  )
  await page.route('**/auth/v1/resend*', (r) => {
    resends++
    return r.fulfill({ json: {} })
  })
  await page.goto('/register')
  await page.getByLabel('First name', { exact: true }).fill('Fixture')
  await page.getByLabel('Last name', { exact: true }).fill('Rider')
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('Fixture private passphrase 2026!')
  await page
    .getByLabel('Confirm password', { exact: true })
    .fill('Fixture private passphrase 2026!')
  await page.getByRole('button', { name: 'Register', exact: true }).click()
  await page.waitForURL(/\/login\?registered=1/)
  await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
  await page.getByLabel('Password', { exact: true }).fill('Fixture private passphrase 2026!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(/\/verify-email$/)
  await expect(
    page.getByText('A verification email was recently requested.', { exact: false }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /Send again in/ })).toBeDisabled()
  expect(resends).toBe(0)
})

for (const callback of ['/auth/confirm', '/auth/confirm?flow=login']) {
  for (const role of ['user', 'employee', 'admin'] as const) {
    test(`A verified ${callback} session enters the ${role} destination without a second login`, async ({
      page,
    }) => {
      await mockSystem(page, role, { seedSession: false })
      let logouts = 0
      await page.route('**/auth/v1/logout*', (r) => {
        logouts++
        return r.fulfill({ status: 204 })
      })
      await page.goto(callback + confirmationFragment(role))
      await page.waitForURL(
        role === 'user' ? /\/account$/ : role === 'employee' ? /\/employee$/ : /\/admin$/,
      )
      await expect(
        page.getByRole('heading', {
          name:
            role === 'user'
              ? 'My profile'
              : role === 'employee'
                ? 'Employee dashboard'
                : 'Admin dashboard',
          exact: true,
        }),
      ).toBeVisible()
      expect(logouts).toBe(0)
      await page.reload()
      await expect(
        page.getByRole('heading', {
          name:
            role === 'user'
              ? 'My profile'
              : role === 'employee'
                ? 'Employee dashboard'
                : 'Admin dashboard',
          exact: true,
        }),
      ).toBeVisible()
    })
  }
}

for (const callback of ['/auth/confirm', '/auth/confirm?flow=login']) {
  test(`Confirmation in a new tab also completes the waiting verification page using ${callback}`, async ({
    page,
    context,
  }) => {
    await mockSystem(page, 'user', { seedSession: false })
    let resends = 0
    await page.route('**/auth/v1/token*', (r) =>
      r.fulfill({
        status: 400,
        json: { error_code: 'email_not_confirmed', msg: 'Email not confirmed' },
      }),
    )
    await page.route('**/auth/v1/resend*', (r) => {
      resends++
      return r.fulfill({ json: {} })
    })
    await page.goto('/login')
    await page.getByLabel('Email address', { exact: true }).fill('fixture@example.invalid')
    await page.getByLabel('Password', { exact: true }).fill('Fixture private passphrase 2026!')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL(/\/verify-email$/)
    await expect(page.getByText('Verification request accepted.', { exact: false })).toBeVisible()
    const emailTab = await context.newPage()
    await mockSystem(emailTab, 'user', { seedSession: false })
    await emailTab.goto(callback + confirmationFragment('user'))
    await emailTab.waitForURL(/\/account$/)
    await page.bringToFront()
    await page.waitForURL(/\/account$/)
    await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible()
    expect(resends).toBe(1)
  })
}

test('A cached session rejected by Auth cannot finish confirmation', async ({ page }) => {
  await mockSystem(page, 'user')
  await page.route('**/auth/v1/user', (r) =>
    r.fulfill({ status: 401, json: { code: 'session_not_found', msg: 'Session not found' } }),
  )
  await page.goto('/auth/confirm')
  await expect(page.getByRole('alert')).toContainText('invalid or has expired')
  await expect(page).toHaveURL(/\/auth\/confirm$/)
})
