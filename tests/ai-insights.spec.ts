import { expect, test } from '@playwright/test'
import { mockSystem, ids, noOverflow } from './fixtures/terminalSystem'

for (const role of ['employee', 'admin'] as const) {
  test(`${role} can inspect honest forecast readiness and record actual aggregate hours`, async ({
    page,
  }) => {
    const { calls } = await mockSystem(page, role)
    await page.goto(`/${role}?tab=insights`)
    await page.getByLabel('Insight terminal').selectOption(ids.a)
    await expect(
      page.getByRole('heading', { name: 'Passenger demand forecast', exact: true }),
    ).toBeVisible()
    await expect(page.getByText('Not trained yet', { exact: true })).toHaveCount(2)
    await expect(page.getByText('Complete observed days:', { exact: false })).toContainText(
      '0 / 35',
    )
    await page.getByText('Record actual hourly terminal counts', { exact: true }).click()
    await expect(page.getByRole('button', { name: 'Save actual counts' })).toBeDisabled()
    await page.getByLabel('Actual passenger boardings').fill('12')
    await page
      .getByRole('checkbox', { name: 'I confirm these are real field counts', exact: false })
      .check()
    await page.getByRole('button', { name: 'Save actual counts' }).click()
    await expect(page.getByText('Actual counts saved.', { exact: false })).toBeVisible()
    const call = calls.find((c) => c.name === 'record_terminal_hour')!
    expect(call.body.p_terminal).toBe(ids.a)
    expect(call.body.p_boardings).toBe(12)
    expect(call.body.p_confirm_real).toBe(true)
    expect(Object.keys(call.body).sort()).toEqual([
      'p_boardings',
      'p_confirm_real',
      'p_hour',
      'p_terminal',
    ])
    await noOverflow(page)
  })
}
test('ordinary users cannot open staff forecasts or enter counts', async ({ page }) => {
  await mockSystem(page, 'user')
  await page.goto('/employee?tab=insights')
  await page.waitForURL(/\/account$/)
  await expect(page.getByLabel('Actual passenger boardings')).toHaveCount(0)
})
test('assistant answers grounded language questions, selects a real bus and abstains safely', async ({
  page,
}) => {
  await mockSystem(page)
  await page.goto('/terminals')
  await page.getByRole('button', { name: 'Open arrival assistant' }).click()
  const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
  await panel.getByLabel('Ask BUSTRA').fill('when will my bus arrive at Fixture Beta Terminal')
  await panel.getByRole('button', { name: 'Ask assistant' }).click()
  await expect(panel.getByLabel('Arrival terminal')).toHaveValue(ids.b)
  await expect(panel.getByLabel('Approaching bus')).toHaveValue(ids.trip)
  await expect(panel).toContainText('Approximate Arrival')
  await expect(panel).toContainText('AI arrival range is not available yet')
  await panel.getByLabel('Ask BUSTRA').fill('next bus to Fixture Beta Terminal')
  await panel.getByRole('button', { name: 'Ask assistant' }).click()
  await expect(panel).toContainText('No upcoming departure')
  await panel.getByLabel('Ask BUSTRA').fill('where is Fixture Alpha Terminal')
  await panel.getByRole('button', { name: 'Ask assistant' }).click()
  await expect(panel).toContainText('Software fixture Alpha address')
  await panel.getByLabel('Ask BUSTRA').fill('photosynthesis quantum galaxies')
  await panel.getByRole('button', { name: 'Ask assistant' }).click()
  await expect(panel).toContainText('I can help with the next bus')
  await noOverflow(page)
})
test('terminal forecast failures do not display invented counts', async ({ page }) => {
  await mockSystem(page, 'employee')
  await page.route('**/functions/v1/terminal-insights', (r) =>
    r.fulfill({ status: 503, json: { error: 'Unavailable' } }),
  )
  await page.goto('/employee?tab=insights')
  await page.getByLabel('Insight terminal').selectOption(ids.a)
  await expect(page.getByRole('alert')).toContainText('Terminal insights unavailable')
  await expect(page.getByText('predicted boardings', { exact: false })).toHaveCount(0)
})

for (const invalid of [false, true]) {
  test(`Arrival card handles ${invalid ? 'invalid' : 'evaluated'} range responses honestly`, async ({
    page,
  }) => {
    const { records } = await mockSystem(page)
    const stamp = records.locations[0].updated_at
    await page.route('**/functions/v1/predict-eta', (r) =>
      r.fulfill({
        json: {
          source: 'ai',
          status: 'ok',
          model_version: 'SOFTWARE-FIXTURE-ONLY',
          minutes: 8,
          road_distance_m: 2500,
          location_updated_at: stamp,
          expected_arrival_at: new Date(Date.parse(stamp) + 480000).toISOString(),
          message: 'Software fixture only.',
          delay: {
            minutes: 6,
            status: 'likely_late',
            source: 'trained_eta_model',
            threshold_minutes: 5,
          },
          arrival_range: {
            lower_minutes: invalid ? -2 : 6,
            upper_minutes: 10,
            earliest_at: new Date(Date.parse(stamp) + 360000).toISOString(),
            latest_at: new Date(Date.parse(stamp) + 600000).toISOString(),
            target_coverage: 0.8,
            evaluated_coverage: 0.8,
          },
        },
      }),
    )
    await page.goto('/terminals')
    await page.getByRole('button', { name: 'Open arrival assistant' }).click()
    const panel = page.getByRole('region', { name: 'BUSTRA AI Assistant', exact: true })
    await panel.getByLabel('Arrival terminal').selectOption(ids.b)
    await panel.getByLabel('Approaching bus').selectOption(ids.trip)
    if (invalid) {
      await expect(panel).toContainText('Invalid arrival range')
      await expect(panel.getByText('AI-Predicted Arrival', { exact: true })).toHaveCount(0)
    } else {
      await expect(panel).toContainText('AI-Predicted Arrival')
      await expect(panel).toContainText('AI delay forecast: About 6 minutes late')
      await expect(panel).toContainText('80% target range; measured test coverage 80%')
    }
  })
}
