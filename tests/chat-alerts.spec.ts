import { expect, test } from '@playwright/test'
import { ids, mockSystem, noOverflow } from './fixtures/terminalSystem'

test('chat keeps multiple messages, supports Enter, clear, minimize and guest email guidance', async ({
  page,
}, info) => {
  await mockSystem(page)
  await page.goto('/map')
  await page.getByRole('button', { name: 'Open arrival assistant' }).click()
  const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
  const input = panel.getByLabel('Ask BUSTRA')
  await input.fill('where is Fixture Alpha Terminal')
  await input.press('Enter')
  await expect(input).toHaveValue('')
  await input.fill('where is Fixture Beta Terminal')
  await input.press('Enter')
  await expect(panel.getByRole('log')).toContainText('Software fixture Alpha address')
  await expect(panel.getByRole('log')).toContainText('Software fixture Beta address')
  await panel.getByRole('button', { name: 'Email me updates', exact: true }).click()
  await expect(panel.getByRole('log')).toContainText('verified account email')
  await panel.getByLabel('Arrival terminal').selectOption(ids.b)
  await panel.getByLabel('Approaching bus').selectOption(ids.trip)
  await expect(
    panel.getByRole('link', { name: 'Sign in with a verified email to follow this trip' }),
  ).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Turn on email updates' })).toHaveCount(0)
  await panel.getByRole('button', { name: 'Clear chat' }).click()
  await expect(panel.getByRole('log').locator('.chat-message')).toHaveCount(1)
  await panel.getByRole('button', { name: 'When will my bus arrive?', exact: true }).click()
  await expect(panel.getByRole('log').locator('.chat-user')).toHaveCount(1)
  await panel.getByRole('button', { name: 'Minimize arrival assistant', exact: true }).click()
  await page.getByRole('button', { name: 'Open arrival assistant' }).click()
  await expect(panel.getByRole('log').locator('.chat-user')).toHaveCount(1)
  await input.fill('Next bus?')
  await expect(input).toBeInViewport()
  await noOverflow(page)
  await panel.screenshot({ path: `.artifacts/chat-alerts-${info.project.name}.png` })
})

test('email alerts require explicit opt-in, send no recipient and restore saved subscription', async ({
  page,
}) => {
  await mockSystem(page, 'user')
  await page.route('**/rest/v1/rpc/trip_alert_delivery_status', (r) =>
    r.fulfill({ json: { ready: true } }),
  )
  let enabled = false
  const saves: unknown[] = []
  await page.route('**/rest/v1/rpc/my_trip_alerts', (r) =>
    r.fulfill({ json: enabled ? [{ trip_id: ids.trip, enabled, events: [] }] : [] }),
  )
  await page.route('**/rest/v1/rpc/set_trip_alert', (r) => {
    const body = r.request().postDataJSON()
    saves.push(body)
    enabled = body.p_enabled
    return r.fulfill({ json: { enabled } })
  })
  await page.goto('/map')
  async function selectTrip() {
    await page.getByRole('button', { name: 'Open arrival assistant' }).click()
    const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
    await panel.getByLabel('Arrival terminal').selectOption(ids.b)
    await panel.getByLabel('Approaching bus').selectOption(ids.trip)
    return panel
  }
  let panel = await selectTrip()
  await expect(panel.getByRole('button', { name: 'Turn on email updates' })).toBeEnabled()
  expect(saves).toHaveLength(0)
  await panel.getByRole('button', { name: 'Turn on email updates' }).click()
  await expect(panel.getByRole('status')).toContainText('Email updates are on')
  expect(saves).toEqual([{ p_trip: ids.trip, p_enabled: true }])
  await page.reload()
  panel = await selectTrip()
  await expect(panel.getByRole('button', { name: 'Turn off email updates' })).toBeVisible()
  await panel.getByRole('button', { name: 'Turn off email updates' }).click()
  expect(saves).toEqual([
    { p_trip: ids.trip, p_enabled: true },
    { p_trip: ids.trip, p_enabled: false },
  ])
  await expect(panel.getByRole('button', { name: 'Turn on email updates' })).toBeVisible()
  await noOverflow(page)
})

test('email server failure never displays a successful subscription', async ({ page }) => {
  await mockSystem(page, 'user')
  await page.route('**/rest/v1/rpc/trip_alert_delivery_status', (r) =>
    r.fulfill({ json: { ready: true } }),
  )
  await page.route('**/rest/v1/rpc/my_trip_alerts', (r) => r.fulfill({ json: [] }))
  await page.route('**/rest/v1/rpc/set_trip_alert', (r) =>
    r.fulfill({ status: 503, json: { message: 'Software fixture delivery backend unavailable' } }),
  )
  await page.goto('/map')
  await page.getByRole('button', { name: 'Open arrival assistant' }).click()
  const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
  await panel.getByLabel('Arrival terminal').selectOption(ids.b)
  await panel.getByLabel('Approaching bus').selectOption(ids.trip)
  await panel.getByRole('button', { name: 'Turn on email updates' }).click()
  await expect(panel.getByRole('alert')).toContainText('Could not update email alerts')
  await expect(panel.getByRole('button', { name: 'Turn off email updates' })).toHaveCount(0)
})

test('unconfigured email delivery has an honest unavailable state and prevents new opt-in', async ({
  page,
}) => {
  await mockSystem(page, 'user')
  await page.route('**/rest/v1/rpc/trip_alert_delivery_status', (r) =>
    r.fulfill({ json: { ready: false } }),
  )
  await page.route('**/rest/v1/rpc/my_trip_alerts', (r) => r.fulfill({ json: [] }))
  await page.goto('/map')
  await page.getByRole('button', { name: 'Open arrival assistant' }).click()
  const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
  await panel.getByLabel('Arrival terminal').selectOption(ids.b)
  await panel.getByLabel('Approaching bus').selectOption(ids.trip)
  await expect(panel.getByRole('button', { name: 'Turn on email updates' })).toBeDisabled()
  await expect(panel).toContainText('Email delivery is temporarily unavailable')
})
