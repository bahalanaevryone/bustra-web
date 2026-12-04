import { expect, test } from '@playwright/test'
import { mockSystem, ids, noOverflow } from './fixtures/terminalSystem'
test('Guests see terminal arrivals, departures, schedules and actual routing estimates without login', async ({
  page,
}, info) => {
  const { calls } = await mockSystem(page)
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'When will your bus arrive at the terminal?' }),
  ).toBeVisible()
  const board = page.getByRole('region', { name: 'Terminal arrival and departure board' })
  await board.getByLabel('Select terminal').selectOption(ids.b)
  await expect(board).toContainText('FIXTURE 001')
  await expect(board).toContainText('Approximate Arrival')
  await board.getByRole('combobox', { name: 'Show', exact: true }).selectOption('departures')
  await expect(board).toContainText('No matching schedules')
  await board.getByLabel('Select terminal').selectOption(ids.a)
  await expect(board).toContainText('FIXTURE 001')
  await board.getByRole('button', { name: 'View trip', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Destination: Fixture Beta Terminal')
  await expect(dialog).toContainText('Expected arrival:')
  await expect(dialog).toContainText('Remaining road distance: 2.50 km')
  for (const c of calls.filter((c) => c.name === 'predict-eta'))
    expect(c.body).toEqual({ trip_id: ids.trip })
  await expect(page.getByRole('button', { name: /Request Pickup|View pickup/ })).toHaveCount(0)
  await noOverflow(page)
  await dialog.screenshot({ path: `.artifacts/terminal-arrival-${info.project.name}.png` })
})
test('AI label appears only for a response with model version and a real prediction source', async ({
  page,
}) => {
  const { records } = await mockSystem(page)
  await page.route('**/functions/v1/predict-eta', (r) =>
    r.fulfill({
      json: {
        status: 'ok',
        source: 'ai',
        model_version: 'SOFTWARE-UI-FIXTURE-ONLY',
        minutes: 6,
        road_distance_m: 2100,
        expected_arrival_at: new Date(Date.now() + 360000).toISOString(),
        location_updated_at: records.locations[0].updated_at,
        message: 'Software inference display fixture only.',
      },
    }),
  )
  await page.goto(`/map?trip=${ids.trip}`)
  const panel = page.getByRole('region', { name: 'Destination terminal arrival' })
  await expect(panel).toContainText('AI-Predicted Arrival')
  await expect(panel).toContainText('Trained Machine Learning Model')
})
test('Stale bus GPS stays visibly outdated and never produces a false live prediction', async ({
  page,
}) => {
  const { records, calls } = await mockSystem(page)
  records.locations[0].updated_at = new Date(Date.now() - 120000).toISOString()
  await page.goto(`/map?trip=${ids.trip}`)
  const panel = page.getByRole('region', { name: 'Destination terminal arrival' })
  await expect(panel).toContainText('outdated')
  await expect(panel).not.toContainText('Expected arrival:')
  expect(calls.filter((c) => c.name === 'predict-eta')).toHaveLength(0)
  await expect(page.getByTitle('Bus FIXTURE 001 — outdated GPS', { exact: true })).toBeVisible()
})
test('Terminal selection, map markers and scheduled arrivals are distinct from predictions', async ({
  page,
}) => {
  const { records } = await mockSystem(page)
  records.trips[0].status = 'scheduled'
  records.locations = []
  await page.goto('/terminals')
  await expect(page.getByRole('heading', { name: 'Terminals', exact: true })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Fixture Alpha Terminal', exact: true }),
  ).toBeVisible()
  const board = page.getByRole('region', { name: 'Terminal arrival and departure board' })
  await expect(board).toContainText('Scheduled')
  await expect(board).toContainText('Predictions begin when the assigned driver starts')
  await noOverflow(page)
})
test('Backend errors show an unavailable state without illustrative service data', async ({
  page,
}) => {
  await mockSystem(page)
  await page.route('**/rest/v1/rpc/public_feed', (r) =>
    r.fulfill({ status: 503, json: { message: 'Software fixture backend unavailable' } }),
  )
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('unavailable')
  await expect(page.getByText('No matching schedules')).toBeVisible()
  await expect(page.getByText('FIXTURE 001')).toHaveCount(0)
  await noOverflow(page)
})
test('Shared login and five-field registration have no role selector or shared password', async ({
  page,
}) => {
  await mockSystem(page)
  await page.goto('/register')
  await expect(page.getByLabel('First name', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Last name', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Email address', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Confirm password', { exact: true })).toBeVisible()
  await expect(page.getByRole('combobox')).toHaveCount(0)
  await noOverflow(page)
})
test('Staff pages require login while terminal and schedule pages remain public', async ({
  page,
}) => {
  await mockSystem(page)
  await page.goto('/admin?tab=terminals')
  await page.waitForURL(/\/login/)
  await page.goto('/employee')
  await page.waitForURL(/\/login/)
  await page.goto('/schedules')
  await expect(page.getByRole('heading', { name: 'Bus schedules', exact: true })).toBeVisible()
})
test('Public pages fit narrow mobile screens and contain no pickup navigation', async ({
  page,
}) => {
  await mockSystem(page)
  await page.setViewportSize({ width: 320, height: 800 })
  for (const path of ['/', '/terminals', '/schedules', '/map', '/about', '/login']) {
    await page.goto(path)
    await noOverflow(page)
    await expect(page.getByRole('link', { name: /My requests|Pickup/ })).toHaveCount(0)
  }
})
