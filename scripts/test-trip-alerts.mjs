// Isolated database fixtures only; never sends email or creates production training data.
import assert from 'node:assert/strict'
export async function testTripAlerts({ db, test, as, value, denied, user, driver, admin }) {
  const base = (
    await db.query(
      'select bus_id,origin_terminal_id,destination_terminal_id from public.trips where not terminal_review_required order by created_at limit 1',
    )
  ).rows[0]
  const schedule = {
    ...base,
    driver_id: driver,
    departure_at: new Date(Date.now() + 40 * 86400000).toISOString(),
    scheduled_arrival_at: new Date(Date.now() + 40 * 86400000 + 3600000).toISOString(),
  }
  const trip = await as(driver, () =>
    value('select public.manage_trip(null,$1)', [JSON.stringify(schedule)]),
  )
  const subscribe = (enabled = true) =>
    value('select public.set_trip_alert($1,$2)', [trip, enabled])
  const queue = (kind, payload = {}) =>
    db.query('select private.queue_trip_alert($1,$2,$3)', [trip, kind, JSON.stringify(payload)])
  const claim = () => value('select public.claim_trip_alerts(10)')
  const finish = (row, success = true) =>
    value('select public.finish_trip_alert($1,$2,$3,$4)', [
      row.id,
      row.lease_id,
      success,
      success ? null : 'ETIMEDOUT',
    ])
  await test('new email opt-ins require an actual recent delivery health check; users cannot forge readiness', async () => {
    assert.deepEqual(
      await as(null, () => value('select public.trip_alert_delivery_status()'), 'anon'),
      { ready: false },
    )
    await as(user, () => denied(subscribe, /temporarily unavailable/))
    await as(user, () => denied(() => value('select public.set_trip_alert_delivery(true)')))
    await value('select public.set_trip_alert_delivery(true)') // Isolated worker health fixture only.
    assert.deepEqual(await as(user, () => value('select public.trip_alert_delivery_status()')), {
      ready: true,
    })
  })
  await test('scheduled worker nonces are service-only, single-use and short-lived', async () => {
    const nonce = '00000000-0000-4000-8000-000000000099'
    await as(user, () =>
      denied(() => value('select public.claim_trip_alert_invocation($1,now())', [nonce])),
    )
    assert.equal(await value('select public.claim_trip_alert_invocation($1,now())', [nonce]), true)
    assert.equal(await value('select public.claim_trip_alert_invocation($1,now())', [nonce]), false)
    assert.equal(
      await value(
        "select public.claim_trip_alert_invocation(gen_random_uuid(),now()-interval '91 seconds')",
      ),
      false,
    )
    assert.equal(
      await value(
        "select public.claim_trip_alert_invocation(gen_random_uuid(),now()+interval '6 seconds')",
      ),
      false,
    )
  })
  await test('trip alerts deny guests, unverified users, private reads and browser queue/recipient control', async () => {
    await as(null, () => denied(subscribe), 'anon')
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [user])
    await as(user, () => denied(subscribe, /verified email/))
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [user])
    for (const actor of [user, driver, admin])
      await as(actor, async () => {
        await denied(() => db.query('select * from private.trip_alert_subscriptions'))
        await denied(() => value('select public.claim_trip_alerts(10)'))
        await denied(() =>
          value("select public.queue_trip_estimate_alert($1,now(),3,'routing')", [trip]),
        )
        await denied(() =>
          value('select public.unsubscribe_trip_alert(gen_random_uuid(),gen_random_uuid())'),
        )
      })
  })
  await test('verified opt-in is idempotent, account-owned and absent from the public feed', async () => {
    await as(user, subscribe)
    await as(user, subscribe)
    assert.equal(await value('select count(*) from private.trip_alert_subscriptions'), 1)
    const own = await as(user, () => value('select public.my_trip_alerts()'))
    assert.equal(own[0].trip_id, trip)
    assert.equal(own[0].enabled, true)
    assert.deepEqual(await as(admin, () => value('select public.my_trip_alerts()')), [])
    const feed = await as(null, () => value('select public.public_feed()'), 'anon')
    assert.ok(!JSON.stringify(feed).includes('unsubscribe_token'))
    await as(admin, () => subscribe(false))
    assert.equal(await value('select enabled from private.trip_alert_subscriptions'), true)
  })
  await test('route estimate alerts require current authoritative GPS and reject incomplete estimates', async () => {
    await db.query(
      "update public.trips set status='active',departure_at=now()-interval '30 minutes',scheduled_arrival_at=now()+interval '30 minutes' where id=$1",
      [trip],
    )
    const origin = (
      await db.query('select latitude,longitude from public.terminals where id=$1', [
        base.origin_terminal_id,
      ])
    ).rows[0]
    await db.query(
      'insert into public.bus_location(trip_id,latitude,longitude,updated_at,accuracy_m,speed_kmh) values($1,$2,$3,now(),5,30)',
      [trip, origin.latitude, origin.longitude],
    )
    const fix = await value('select updated_at from public.bus_location where trip_id=$1', [trip])
    for (const args of [
      [new Date(Date.now() - 120000).toISOString(), 5, 'routing'],
      [fix, null, 'routing'],
      [fix, -1, 'routing'],
      [fix, 5, null],
      [fix, 5, 'invented'],
    ])
      await db.query('select public.queue_trip_estimate_alert($1,$2,$3,$4)', [trip, ...args])
    assert.equal(await value('select count(*) from private.trip_alert_outbox'), 0)
    await db.query("select public.queue_trip_estimate_alert($1,$2,8,'routing')", [trip, fix])
    await db.query("select public.queue_trip_estimate_alert($1,$2,7,'routing')", [trip, fix])
    assert.equal(await value("select count(*) from private.trip_alert_outbox where kind='near'"), 1)
  })
  await test('outbox uses exclusive leases, retry backoff and stale acknowledgements cannot send twice', async () => {
    const [first] = await claim()
    assert.ok(first)
    assert.equal(first.email, user + '@example.invalid')
    assert.deepEqual(await claim(), [])
    await finish(first, false)
    assert.deepEqual(await claim(), [])
    await db.query(
      "update private.trip_alert_outbox set available_at=now()-interval '1 second' where id=$1",
      [first.id],
    )
    const [second] = await claim()
    assert.notEqual(second.lease_id, first.lease_id)
    await finish(first)
    assert.equal(
      await value('select state from private.trip_alert_outbox where id=$1', [first.id]),
      'sending',
    )
    await finish(second)
    assert.deepEqual(await claim(), [])
    assert.equal(
      await value('select attempts from private.trip_alert_outbox where id=$1', [first.id]),
      2,
    )
  })
  await test('verified arrival and cancellation triggers queue events without passenger polling', async () => {
    await db.query(
      "update public.trips set status='arrived',actual_arrival_at=now(),arrival_method='gps_dwell' where id=$1",
      [trip],
    )
    assert.equal(
      await value("select count(*) from private.trip_alert_outbox where kind='arrived'"),
      1,
    )
    await db.query("update public.trips set status='completed' where id=$1", [trip])
    assert.equal(
      await value("select count(*) from private.trip_alert_outbox where kind='arrived'"),
      1,
    )
    const [arrival] = await claim()
    assert.equal(arrival.kind, 'arrived')
    await finish(arrival)
    // Separate upcoming trip: cancellation remains protected by the operational RPC.
    const next = await as(driver, () =>
      value('select public.manage_trip(null,$1)', [
        JSON.stringify({
          ...schedule,
          departure_at: new Date(Date.parse(schedule.departure_at) + 7200000).toISOString(),
          scheduled_arrival_at: new Date(
            Date.parse(schedule.scheduled_arrival_at) + 7200000,
          ).toISOString(),
        }),
      ]),
    )
    await as(user, () => value('select public.set_trip_alert($1,true)', [next]))
    await as(driver, () => value('select public.cancel_schedule($1)', [next]))
    const [cancel] = await claim()
    assert.equal(cancel.kind, 'cancelled')
    await finish(cancel)
  })
  await test('unsubscribe tokens are validated and revoked, and pending mail respects ownership changes', async () => {
    const sub = (
      await db.query('select * from private.trip_alert_subscriptions where trip_id=$1', [trip])
    ).rows[0]
    assert.equal(
      await value('select public.unsubscribe_trip_alert($1,gen_random_uuid())', [sub.id]),
      false,
    )
    await queue('delayed')
    assert.equal(
      await value('select public.unsubscribe_trip_alert($1,$2)', [sub.id, sub.unsubscribe_token]),
      true,
    )
    assert.equal(
      await value('select public.unsubscribe_trip_alert($1,$2)', [sub.id, sub.unsubscribe_token]),
      false,
    )
    assert.deepEqual(await claim(), [])
    assert.equal(
      await value(
        "select state from private.trip_alert_outbox where subscription_id=$1 and kind='delayed'",
        [sub.id],
      ),
      'skipped',
    )
  })
  await test('published delay persists in the queue; unverified recipients and old subscriptions are excluded', async () => {
    const delayed = await as(driver, () =>
      value('select public.manage_trip(null,$1)', [
        JSON.stringify({
          ...schedule,
          departure_at: new Date(Date.parse(schedule.departure_at) + 14400000).toISOString(),
          scheduled_arrival_at: new Date(
            Date.parse(schedule.scheduled_arrival_at) + 14400000,
          ).toISOString(),
        }),
      ]),
    )
    await as(user, () => value('select public.set_trip_alert($1,true)', [delayed]))
    // Isolated legacy/published status fixture. The current operations UI has no manual delay action.
    await db.query("update public.trips set status='delayed' where id=$1", [delayed])
    assert.equal(
      await value(
        "select count(*) from private.trip_alert_outbox o join private.trip_alert_subscriptions s on s.id=o.subscription_id where s.trip_id=$1 and kind='delayed'",
        [delayed],
      ),
      1,
    )
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [user])
    assert.deepEqual(await claim(), [])
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [user])
    await db.query(
      "update private.trip_alert_subscriptions set expires_at=now()-interval '31 days'",
    )
    await claim()
    assert.equal(await value('select count(*) from private.trip_alert_subscriptions'), 0)
    assert.equal(await value('select count(*) from private.trip_alert_outbox'), 0)
  })
}
