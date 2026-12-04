// Isolated PGlite tests. No hosted requests and no production training observations.
import assert from 'node:assert/strict'
export async function testTerminalInsights({ db, test, as, value, denied, admin, user, driver }) {
  const terminal = await value(
    "select id from public.terminals where status='active' and archived_at is null order by name limit 1",
  )
  const hour = await value("select date_trunc('hour',now())-interval '1 hour'")
  const call = (boardings, real = true, at = hour) =>
    value('select public.record_terminal_hour($1,$2,$3,$4)', [terminal, at, boardings, real])
  await test('terminal counts deny guests, ordinary users, unverified staff and direct table access', async () => {
    await as(null, () => denied(() => call(5)), 'anon')
    await as(user, () => denied(() => call(5), /staff access/))
    await as(admin, () =>
      denied(() => db.query('select * from private.terminal_hour_observations')),
    )
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [driver])
    await as(driver, () => denied(() => call(5), /staff access/))
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [driver])
  })
  await test('hourly counts reject simulations, incomplete hours and invalid passenger counts', async () => {
    await as(driver, async () => {
      await denied(() => call(5, false), /actual field counts/)
      await denied(() => call(-1), /actual boarding count/)
      await denied(
        () => call(5, true, new Date(Date.now() + 3600000).toISOString()),
        /completed whole hour/,
      )
      await denied(
        () => call(5, true, new Date(Date.parse(hour) + 60000).toISOString()),
        /completed whole hour/,
      )
    })
    assert.equal(await value('select count(*) from private.terminal_hour_observations'), 0)
  })
  await test('counts store one terminal hour, derive arrivals and revise without duplicate samples', async () => {
    const result = await as(driver, () => call(8))
    assert.equal(result.status, 'recorded')
    assert.ok(Number.isInteger(result.verified_bus_arrivals))
    await as(admin, () => call(9))
    assert.equal(await value('select count(*) from private.terminal_hour_observations'), 1)
    assert.equal(await value('select boardings from private.terminal_hour_observations'), 9)
    assert.equal(await value('select revision from private.terminal_hour_observations'), 2)
    const status = await as(driver, () => value('select public.terminal_insight_status()'))
    const item = status.terminals.find((t) => t.terminal_id === terminal)
    assert.equal(item.recorded_hours, 1)
    assert.equal(item.complete_days, 0)
    await as(user, () =>
      denied(() => value('select public.terminal_insight_status()'), /staff access/),
    )
  })
}
