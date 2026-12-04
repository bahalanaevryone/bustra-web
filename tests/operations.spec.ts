import { expect, test } from '@playwright/test'
import { mockSystem, ids, noOverflow } from './fixtures/terminalSystem'
test('Admin registers a terminal with manual map fallback and explicit coordinate confirmation', async ({
  page,
}, info) => {
  const { calls } = await mockSystem(page, 'admin')
  await page.route('https://photon.komoot.io/**', (r) =>
    r.fulfill({ status: 503, json: { message: 'Fixture geocoder unavailable' } }),
  )
  await page.goto('/admin?tab=terminals')
  await page.getByRole('button', { name: 'Add terminal', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Terminal name', { exact: true }).fill('Fixture Registered Terminal')
  await dialog
    .getByRole('combobox', { name: 'Terminal', exact: true })
    .fill('Fixture unavailable search')
  await expect(dialog.getByText(/unavailable|Could not|failed/i).first()).toBeVisible()
  await dialog.locator('.schedule-route-map').click({ position: { x: 150, y: 140 } })
  await dialog.getByLabel('Address / location name').fill('Manual software fixture address')
  const latitude = Number(await dialog.getByLabel('Latitude', { exact: true }).inputValue()),
    longitude = Number(await dialog.getByLabel('Longitude', { exact: true }).inputValue())
  await expect(dialog.getByRole('button', { name: 'Save Terminal', exact: true })).toBeDisabled()
  await dialog
    .getByRole('checkbox', { name: 'I confirm this is the actual terminal location.' })
    .check()
  await dialog.getByRole('button', { name: 'Save Terminal', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  const saved = calls.find((c) => c.name === 'admin_save')!
  expect(saved.body.p_data).toMatchObject({
    name: 'Fixture Registered Terminal',
    address: 'Manual software fixture address',
    latitude,
    longitude,
  })
  expect(Number.isFinite(latitude) && Number.isFinite(longitude)).toBe(true)
  await noOverflow(page)
  await page.screenshot({ path: `.artifacts/terminal-management-${info.project.name}.png` })
})
test('Admin bus registration requires a registered home terminal', async ({ page }) => {
  const { calls } = await mockSystem(page, 'admin')
  await page.goto('/admin?tab=buses')
  await page.getByRole('button', { name: 'Add bus', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Bus plate number').fill('FIXTURE 002')
  await dialog.getByLabel('Bus name / identifier').fill('Fixture new bus')
  await dialog.getByLabel('Passenger capacity').fill('35')
  const home = dialog.getByLabel('Assigned home terminal')
  await expect(home).toHaveValue('')
  await home.selectOption(ids.a)
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.find((c) => c.name === 'admin_save')!.body.p_data.home_terminal_id).toBe(ids.a)
})
test('Admin can add schedules while completed history remains protected', async ({ page }) => {
  const { records } = await mockSystem(page, 'admin')
  records.trips[0].status = 'completed'
  await page.goto('/admin?tab=trips')
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add schedule', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Edit schedule/ })).toHaveCount(0)
  await expect(page.getByRole('cell', { name: 'Completed', exact: true })).toBeVisible()
  await noOverflow(page)
})
for (const role of ['employee', 'admin'] as const) {
  test(`${role} selects registered terminals and saves timezone-safe scheduled arrival`, async ({
    page,
  }) => {
    const { calls, records } = await mockSystem(page, role)
    await page.goto(`/${role}?tab=trips`)
    await page.getByRole('button', { name: 'Add schedule', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Select bus').selectOption(ids.bus)
    await dialog.getByRole('combobox', { name: 'Origin Terminal', exact: true }).selectOption(ids.a)
    await dialog
      .getByRole('combobox', { name: 'Destination Terminal', exact: true })
      .selectOption(ids.b)
    await expect(dialog.getByText('Generated route:')).toContainText(
      'Fixture Alpha Terminal \u2192 Fixture Beta Terminal',
    )
    await dialog.getByLabel('Departure date (PHT)').fill('2026-12-05')
    await dialog.getByLabel('Departure time (PHT)').fill('08:00')
    await dialog.getByLabel('Scheduled arrival (PHT)').fill('2026-12-05T10:00')
    await dialog
      .getByRole('combobox', { name: 'Assigned driver', exact: true })
      .selectOption(ids.employee)
    await dialog.getByRole('button', { name: 'Save Schedule', exact: true }).click()
    await expect(dialog).not.toBeVisible()
    expect(calls.find((c) => c.name === 'manage_trip')!.body.p_data).toMatchObject({
      origin_terminal_id: ids.a,
      destination_terminal_id: ids.b,
      departure_at: '2026-12-05T00:00:00.000Z',
      scheduled_arrival_at: '2026-12-05T02:00:00.000Z',
    })
    expect(records.trips.at(-1)?.created_by).toBe(role === 'admin' ? ids.admin : ids.employee)
    expect(records.trips.at(-1)?.driver_id).toBe(ids.employee)
    await expect(
      page.getByRole('button', { name: 'Start Sharing Location', exact: true }),
    ).toHaveCount(0)
    await noOverflow(page)
  })
}

test('Admin Create Schedule navigation opens the form and preserves assignment boundaries', async ({
  page,
}) => {
  const { records } = await mockSystem(page, 'admin')
  records.trips[0].status = 'scheduled'
  records.trips[0].departure_at = new Date(Date.now() + 3600000).toISOString()
  await page.goto('/admin?tab=create')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Add schedule', exact: true })).toBeVisible()
  await expect(dialog.getByLabel('Assigned driver').locator('option')).toHaveCount(2)
  await expect(
    dialog.getByLabel('Assigned driver').locator(`option[value="${ids.admin}"]`),
  ).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('button', { name: /Edit schedule/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Cancel schedule/ })).toHaveCount(0)
})

test('Admin can edit and cancel its own unstarted schedule while history is retained', async ({
  page,
}) => {
  const { records, calls } = await mockSystem(page, 'admin')
  Object.assign(records.trips[0], {
    created_by: ids.admin,
    status: 'scheduled',
    departure_at: '2026-12-05T00:00:00Z',
    scheduled_arrival_at: '2026-12-05T02:00:00Z',
  })
  await page.goto('/admin?tab=trips')
  await page.getByRole('button', { name: /Edit schedule/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Scheduled arrival (PHT)').fill('2026-12-05T11:00')
  await dialog.getByRole('button', { name: 'Save Schedule', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(calls.find((c) => c.name === 'manage_trip')?.body.p_id).toBe(ids.trip)
  await page.getByRole('button', { name: 'Cancel schedule FIXTURE 001', exact: true }).click()
  await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click()
  await page.getByRole('button', { name: 'History', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'Cancelled', exact: true })).toBeVisible()
  expect(records.trips).toHaveLength(1)
  expect(calls.filter((c) => c.name === 'cancel_schedule')).toHaveLength(1)
})
test('Employee schedule form rejects identical terminals and backend schedule conflicts', async ({
  page,
}) => {
  await mockSystem(page, 'employee')
  await page.goto('/employee?tab=trips')
  await page.getByRole('button', { name: 'Add schedule', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Select bus').selectOption(ids.bus)
  await dialog.getByRole('combobox', { name: 'Origin Terminal', exact: true }).selectOption(ids.a)
  await dialog
    .getByRole('combobox', { name: 'Destination Terminal', exact: true })
    .selectOption(ids.a)
  await dialog.getByLabel('Departure date (PHT)').fill('2026-12-05')
  await dialog.getByLabel('Departure time (PHT)').fill('08:00')
  await dialog.getByLabel('Scheduled arrival (PHT)').fill('2026-12-05T10:00')
  await dialog.getByRole('button', { name: 'Save Schedule', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('different terminals')
  await dialog
    .getByRole('combobox', { name: 'Destination Terminal', exact: true })
    .selectOption(ids.b)
  await page.route('**/rest/v1/rpc/manage_trip', (r) =>
    r.fulfill({ status: 400, json: { message: 'The bus or driver has an overlapping trip.' } }),
  )
  await dialog.getByRole('button', { name: 'Save Schedule', exact: true }).click()
  await expect(dialog.getByRole('alert')).toContainText('overlapping trip')
})
test('Assigned authorized operator shares location and collects terminal observations without any passenger action', async ({
  page,
  context,
}) => {
  const { calls } = await mockSystem(page, 'employee')
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 13.221, longitude: 120.59, accuracy: 5 })
  await page.goto('/employee?tab=operations')
  const start = page.getByRole('button', { name: 'Start Sharing Location', exact: true })
  await expect(start).toBeDisabled()
  await page
    .getByRole('checkbox', {
      name: 'I am safely parked and authorized to use the tracking controls.',
    })
    .check()
  await start.click()
  await expect.poll(() => calls.filter((c) => c.name === 'publish_location').length).toBe(1)
  await expect
    .poll(() => calls.some((c) => c.name === 'predict-eta' && c.body.action === 'collect'))
    .toBe(true)
  expect(calls.find((c) => c.name === 'predict-eta' && c.body.action === 'collect')!.body).toEqual({
    trip_id: ids.trip,
    action: 'collect',
  })
  await page.getByRole('button', { name: 'Stop Sharing Location', exact: true }).click()
  await expect(page.getByText(/Location sharing is off/)).toBeVisible()
  await noOverflow(page)
})
test('Unassigned Employees have no tracking controls and denied GPS is explained', async ({
  page,
  context,
}) => {
  const { records } = await mockSystem(page, 'employee')
  records.trips[0].driver_id = ids.admin
  await page.goto('/employee?tab=operations')
  await expect(page.getByText('No assigned trip', { exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Start Sharing Location', exact: true }),
  ).toHaveCount(0)
  records.trips[0].driver_id = ids.employee
  await page.reload()
  await context.clearPermissions()
  await page.getByRole('checkbox', { name: /I am safely parked/ }).check()
  await page.getByRole('button', { name: 'Start Sharing Location', exact: true }).click()
  await expect(page.getByText(/GPS permission denied/)).toBeVisible()
})
test('Employee confirms terminal arrival then completes the trip, preserving history', async ({
  page,
}) => {
  const { calls } = await mockSystem(page, 'employee')
  await page.goto('/employee?tab=operations')
  await page.getByRole('checkbox', { name: /I am safely parked/ }).check()
  await page
    .getByLabel('Arrival confirmation reason')
    .fill('Software fixture: safely stopped at terminal')
  await page.getByRole('button', { name: 'Confirm terminal arrival', exact: true }).click()
  await expect.poll(() => calls.some((c) => c.name === 'confirm_terminal_arrival')).toBe(true)
  await expect(page.getByRole('button', { name: 'Complete trip', exact: true })).toBeEnabled()
  await page.getByRole('button', { name: 'Complete trip', exact: true }).click()
  expect(calls.find((c) => c.name === 'manage_trip')!.body.p_data).toEqual({ status: 'completed' })
})
test('Admin promotion uses the existing account and role-only permissions', async ({ page }) => {
  const { calls, records } = await mockSystem(page, 'admin')
  await page.goto('/admin?tab=profiles')
  await page.getByRole('button', { name: 'Edit user Fixture', exact: true }).last().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Account access').selectOption('employee')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.find((c) => c.name === 'admin_update_user')!.body).toMatchObject({
    p_user: ids.user,
    p_role: 'employee',
  })
  expect(records.profiles.find((p) => p.id === ids.user)!.role).toBe('employee')
})
test('A promoted signed-in user refreshes permissions and reaches the Employee Dashboard', async ({
  page,
}) => {
  const { records } = await mockSystem(page, 'user')
  await page.goto('/account')
  await expect(page.getByRole('heading', { name: 'My profile', exact: true })).toBeVisible()
  records.profiles.find((p) => p.id === ids.user)!.role = 'employee'
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.waitForURL(/\/employee/)
  await expect(page.getByRole('heading', { name: 'Employee dashboard', exact: true })).toBeVisible()
})
test('AI monitoring reports untrained terminal data without invented model accuracy', async ({
  page,
}, info) => {
  await mockSystem(page, 'admin')
  await page.goto('/admin')
  await page.getByText('AI prediction status', { exact: true }).click()
  const panel = page.getByRole('region', { name: 'Admin AI Status' })
  await expect(panel).toContainText('AI model not yet trained')
  await expect(panel).toContainText('Not evaluated')
  await expect(panel).toContainText(
    '60 verified observations from 30 completed real terminal trips',
  )
  await expect(panel).not.toContainText('Model MAE: 0')
  await noOverflow(page)
  await panel.screenshot({ path: `.artifacts/terminal-ai-status-${info.project.name}.png` })
})
test('Legacy buses, routes and schedules require explicit registered terminal review', async ({
  page,
}) => {
  const { records } = await mockSystem(page, 'admin')
  records.buses[0].home_terminal_id = null
  records.buses[0].terminal_review_required = true
  records.routes[0].origin_terminal_id = null
  records.routes[0].destination_terminal_id = null
  records.trips[0].terminal_review_required = true
  await page.goto('/admin?tab=buses')
  await expect(
    page.getByRole('cell', { name: 'Home terminal review required', exact: true }),
  ).toBeVisible()
  await page.goto('/admin?tab=terminals')
  await page.getByText('Review legacy terminal assignments and road paths', { exact: true }).click()
  await expect(page.getByText('Legacy route terminal review', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Reviewed origin terminal')).toHaveValue('')
})

for (const role of ['user', 'employee'] as const) {
  test(`${role} cannot see management navigation or enter Admin pages`, async ({ page }) => {
    await mockSystem(page, role)
    await page.goto(role === 'employee' ? '/employee' : '/account')
    for (const name of [
      'User Management',
      'Employee Management',
      'Role Management',
      'Terminal Management',
      'Bus Management',
    ]) {
      await expect(
        page.getByRole('button', { name, exact: true, includeHidden: true }),
      ).toHaveCount(0)
      await expect(page.getByRole('link', { name, exact: true, includeHidden: true })).toHaveCount(
        0,
      )
    }
    await expect(page.locator('a[href*="/admin"]')).toHaveCount(0)
    for (const tab of ['profiles', 'roles']) {
      await page.goto(`/admin?tab=${tab}`)
      await page.waitForURL(role === 'employee' ? /\/employee/ : /\/account/)
      await expect(page.getByRole('heading', { name: 'Role Management', exact: true })).toHaveCount(
        0,
      )
    }
  })
}
test('Admin has one User Management page with role editing and history; legacy link redirects', async ({
  page,
}) => {
  const { calls } = await mockSystem(page, 'admin')
  await page.goto('/admin?tab=roles')
  await expect(page).toHaveURL(/\/admin\?tab=profiles$/)
  await expect(page.getByRole('heading', { name: 'User Management', exact: true })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'User Management', exact: true, includeHidden: true }),
  ).toHaveCount(1)
  await expect(
    page.getByRole('button', { name: 'Role Management', exact: true, includeHidden: true }),
  ).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Role change history' })).toBeVisible()
  await page.getByRole('row').filter({ hasText: 'Fixture Visitor' }).getByRole('button').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('First name')).toHaveValue('Fixture')
  await expect(dialog.getByLabel('Last name')).toHaveValue('Visitor')
  await dialog.getByLabel('Account access').selectOption('employee')
  await dialog.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(calls.find((c) => c.name === 'admin_update_user')!.body).toMatchObject({
    p_user: ids.user,
    p_first_name: 'Fixture',
    p_last_name: 'Visitor',
    p_role: 'employee',
  })
})
test('Employee Create Schedule navigation opens the existing terminal schedule form', async ({
  page,
}) => {
  await mockSystem(page, 'employee')
  await page.goto('/employee')
  await expect(page.getByRole('heading', { name: 'Employee dashboard', exact: true })).toBeVisible()
  const toggle = page.getByRole('button', { name: 'Toggle dashboard navigation' })
  if (await toggle.isVisible()) await toggle.click()
  await page.getByRole('button', { name: 'Create Schedule', exact: true }).click()
  await expect(
    page.getByRole('dialog').getByRole('heading', { name: 'Add schedule', exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: 'Origin Terminal', exact: true }),
  ).toBeVisible()
})
