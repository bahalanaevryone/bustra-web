// Isolated PostgreSQL fixtures only. Nothing in this script connects to hosted Supabase.
import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { testTerminalRoles } from './test-terminal-roles.mjs'
import { testTerminalInsights } from './test-terminal-insights.mjs'
import { testTripAlerts } from './test-trip-alerts.mjs'
const db = new PGlite(),
  id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [admin, user, driver, other] = [1, 2, 3, 4].map(id)
let passed = 0
const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0]
async function test(name, fn) {
  await fn()
  console.log('PASS ' + name)
  passed++
}
async function as(uid, fn, role = 'authenticated') {
  await db.exec(`set role ${role}`)
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid ?? ''])
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}
async function denied(fn, pattern) {
  let error
  try {
    await fn()
  } catch (e) {
    error = e
  }
  assert.ok(error, 'Expected denial')
  if (pattern) assert.match(error.message, pattern)
}
const rpc = (name, args = []) =>
  value(`select public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')})`, args)
const save = (entity, data, record = null) =>
  as(admin, () => rpc('admin_save', [entity, record, JSON.stringify(data)]))
try {
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;create schema auth;
 create table auth.users(id uuid primary key,raw_user_meta_data jsonb not null default '{}',email text,encrypted_password text,email_confirmed_at timestamptz default now(),phone_confirmed_at timestamptz,banned_until timestamptz,deleted_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;`)
  const migrations = (await readdir(new URL('../supabase/migrations/', import.meta.url)))
    .filter((n) => n.endsWith('.sql'))
    .sort()
  const terminalMigrationIndex = migrations.findIndex((n) => n.includes('terminal_arrival_system'))
  assert.notEqual(terminalMigrationIndex, -1, 'Terminal migration must exist')
  for (const name of migrations.slice(0, terminalMigrationIndex))
    await db.exec(
      await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'),
    )
  for (const uid of [admin, user, driver, other])
    await db.query(
      `insert into auth.users(id,email,encrypted_password,raw_user_meta_data)values($1,$2,'FIXTURE-PASSWORD-HASH','{"first_name":"Fixture","last_name":"Account","role":"admin"}')`,
      [uid, uid + '@example.invalid'],
    )
  await db.query(
    "update public.profiles set role=case when id=$1 then 'admin' when id in($2,$3)then 'employee' else 'user' end",
    [admin, driver, other],
  )
  await db.query(
    "insert into public.buses(id,plate_number,capacity)values($1,'LEGACY-FIXTURE',40)",
    [id(10)],
  )
  await db.query(
    "insert into public.routes(id,route_name,origin,destination,origin_lat,origin_lng,destination_lat,destination_lng)values($1,'legacy','Legacy A','Legacy B',13.22,120.59,13.23,120.59)",
    [id(20)],
  )
  await db.query(
    "insert into public.trips(id,bus_id,route_id,driver_id,created_by,departure_at,status)values($1,$2,$3,$4,$4,now()-interval '1 hour','active')",
    [id(30), id(10), id(20), driver],
  )
  await db.query(
    "insert into public.pickup_requests(id,trip_id,user_id,pickup_latitude,pickup_longitude,status)values($1,$2,$3,13.225,120.59,'pending')",
    [id(40), id(30), user],
  )
  await db.query(
    "insert into public.eta_training_samples(trip_id,request_id,observed_at,hour_of_day,day_of_week,sample_state,rejection_reason)values($1,$2,now(),10,1,'rejected','bus_off_route')",
    [id(30), id(40)],
  )
  for (const name of migrations.slice(terminalMigrationIndex))
    await db.exec(
      await readFile(new URL('../supabase/migrations/' + name, import.meta.url), 'utf8'),
    )
  await test('dashboard SELECT queries include terminal route columns without granting browser writes', async () => {
    for (const actor of [admin, driver])
      await as(actor, async () => {
        for (const table of ['profiles', 'terminals', 'buses', 'routes', 'trips'])
          await db.query(`select * from public.${table} limit 1`)
        const result = await db.query(
          'select origin_terminal_id,destination_terminal_id from public.routes limit 1',
        )
        assert.equal(result.rows.length, 1)
        for (const operation of ['insert', 'update', 'delete'])
          assert.equal(
            await value("select has_table_privilege(current_user,'public.routes',$1)", [operation]),
            false,
          )
      })
    await as(null, () => db.query('select * from public.routes limit 1'), 'anon')
  })
  await test('migration preserves legacy records without inventing terminals or assignments', async () => {
    assert.equal(await value('select count(*) from public.terminals'), 0)
    assert.equal(
      await value('select home_terminal_id from public.buses where id=$1', [id(10)]),
      null,
    )
    assert.equal(
      await value('select terminal_review_required from public.trips where id=$1', [id(30)]),
      true,
    )
    assert.equal(await value('select count(*) from private.legacy_pickup_requests'), 1)
    assert.equal(await value('select count(*) from private.legacy_pickup_eta_samples'), 1)
    assert.equal(await value('select count(*) from public.eta_training_samples'), 0)
  })
  await test('legacy pickup API and historical passenger data are inaccessible to browser accounts', async () => {
    assert.equal(
      await value("select to_regprocedure('public.request_pickup(uuid,numeric,numeric,text)')"),
      null,
    )
    await as(user, () => denied(() => db.query('select * from private.legacy_pickup_requests')))
    await as(admin, () => denied(() => db.query('select * from private.legacy_pickup_eta_samples')))
  })
  await test('signup ignores editable role claims; role changes preserve the auth identity and password', async () => {
    assert.equal(await value('select role from public.profiles where id=$1', [user]), 'user')
    const before = await value('select to_jsonb(u) from auth.users u where id=$1', [user])
    await as(admin, () =>
      rpc('admin_update_user', [user, 'Fixture', 'Account', 'employee', false, 'user']),
    )
    assert.deepEqual(
      await value('select to_jsonb(u) from auth.users u where id=$1', [user]),
      before,
    )
    await as(admin, () =>
      rpc('admin_update_user', [user, 'Fixture', 'Account', 'user', false, 'employee']),
    )
  })
  await test('only active Admins can change roles or authorize operators; last Admin remains protected', async () => {
    await as(user, () =>
      denied(
        () => rpc('admin_update_user', [user, 'Fixture', 'Account', 'admin', true, 'user']),
        /administrator/i,
      ),
    )
    await as(driver, () =>
      denied(() =>
        rpc('admin_update_user', [driver, 'Fixture', 'Account', 'admin', true, 'employee']),
      ),
    )
    await as(admin, () =>
      denied(
        () => rpc('admin_update_user', [admin, 'Fixture', 'Account', 'user', true, 'admin']),
        /last/i,
      ),
    )
  })
  await test('employees cannot register terminals or bypass registry RPCs with direct writes', async () => {
    await as(driver, () =>
      denied(
        () => rpc('admin_save', ['terminals', null, JSON.stringify({ name: 'Forged' })]),
        /administrator/i,
      ),
    )
    await as(admin, () =>
      denied(() =>
        db.query(
          "insert into public.terminals(name,address,latitude,longitude)values('Bypass','No',13,120)",
        ),
      ),
    )
  })
  const a = await save('terminals', {
    name: 'Fixture Alpha',
    address: 'Software fixture A',
    latitude: 13.22,
    longitude: 120.59,
    status: 'active',
  })
  const b = await save('terminals', {
    name: 'Fixture Beta',
    address: 'Software fixture B',
    latitude: 13.23,
    longitude: 120.59,
    status: 'active',
  })
  const c = await save('terminals', {
    name: 'Fixture inactive',
    address: 'Software fixture C',
    latitude: 13.24,
    longitude: 120.59,
    status: 'inactive',
  })
  const busData = {
    plate_number: 'FIELD-FIXTURE-A',
    name: 'Isolated software bus A',
    capacity: 40,
    home_terminal_id: a,
    status: 'active',
  }
  const bus = await save('buses', busData),
    bus2 = await save('buses', {
      ...busData,
      plate_number: 'FIELD-FIXTURE-B',
      name: 'Isolated software bus B',
    })
  await test('bus registry requires an existing active home terminal and validates capacity', async () => {
    await denied(() => save('buses', { ...busData, plate_number: 'BAD-A', home_terminal_id: null }))
    await denied(() => save('buses', { ...busData, plate_number: 'BAD-B', home_terminal_id: c }))
    await denied(() => save('buses', { ...busData, plate_number: 'BAD-C', capacity: 0 }))
  })
  await as(admin, () =>
    rpc('admin_update_user', [driver, 'Fixture', 'Driver', 'employee', false, 'employee']),
  )
  await as(admin, () =>
    rpc('admin_update_user', [other, 'Fixture', 'Other', 'employee', false, 'employee']),
  )
  // Trusted fixture cleanup only; employees cannot cancel an already active trip.
  await db.query("update public.trips set status='cancelled' where id=$1", [id(30)])
  const start = new Date(Date.now() - 120000).toISOString(),
    end = new Date(Date.now() + 3600000).toISOString()
  const schedule = {
    bus_id: bus,
    origin_terminal_id: a,
    destination_terminal_id: b,
    driver_id: driver,
    departure_at: start,
    scheduled_arrival_at: end,
    status: 'scheduled',
  }
  const create = (data = schedule, actor = driver) =>
    as(actor, () => rpc('manage_trip', [null, JSON.stringify(data)]))
  await test('passengers and registry shortcuts cannot create operational schedules', async () => {
    await as(user, () => denied(() => rpc('manage_trip', [null, JSON.stringify(schedule)])))
    await as(admin, () =>
      denied(() => rpc('admin_save', ['trips', null, JSON.stringify(schedule)])),
    )
  })
  await test('Admin creates a schedule, assigns an Employee and maintains only its own unstarted record', async () => {
    const adminSchedule = {
      ...schedule,
      departure_at: new Date(Date.now() + 7 * 86400000).toISOString(),
      scheduled_arrival_at: new Date(Date.now() + 7 * 86400000 + 3600000).toISOString(),
    }
    const saved = await create(adminSchedule, admin)
    const record = (await db.query('select * from public.trips where id=$1', [saved])).rows[0]
    assert.equal(record.created_by, admin)
    assert.equal(record.driver_id, driver)
    assert.equal(record.status, 'scheduled')
    const amended = {
      ...adminSchedule,
      scheduled_arrival_at: new Date(
        Date.parse(adminSchedule.scheduled_arrival_at) + 600000,
      ).toISOString(),
    }
    await as(admin, () => rpc('manage_trip', [saved, JSON.stringify(amended)]))
    await as(other, () =>
      denied(() => rpc('manage_trip', [saved, JSON.stringify(amended)]), /creating or assigned/),
    )
    await as(driver, () => rpc('manage_trip', [saved, JSON.stringify(amended)]))
    await as(admin, () =>
      denied(
        () => rpc('manage_trip', [saved, JSON.stringify({ status: 'active' })]),
        /assigned authorized Employee/,
      ),
    )
    await as(admin, () => denied(() => rpc('publish_location', [saved, 13.22, 120.59, 0, 5])))
    await as(admin, () => rpc('cancel_schedule', [saved]))
    assert.equal(await value('select status from public.trips where id=$1', [saved]), 'cancelled')
  })
  await test('Admin scheduling keeps registry, chronology, overlap and Employee-driver validation', async () => {
    const data = {
      ...schedule,
      departure_at: new Date(Date.now() + 8 * 86400000).toISOString(),
      scheduled_arrival_at: new Date(Date.now() + 8 * 86400000 + 3600000).toISOString(),
    }
    await denied(() => create({ ...data, destination_terminal_id: a }, admin))
    await denied(() => create({ ...data, destination_terminal_id: c }, admin))
    await denied(() => create({ ...data, scheduled_arrival_at: data.departure_at }, admin))
    await denied(() => create({ ...data, driver_id: admin }, admin), /active employee/)
    const saved = await create(data, admin)
    await denied(() => create(data, admin), /overlapping/i)
    await as(admin, () => rpc('cancel_schedule', [saved]))
  })
  await test('unconfirmed and banned Admins cannot create schedules', async () => {
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [admin])
    await denied(() => create(schedule, admin), /Verified Employee or Admin/)
    await db.query(
      "update auth.users set email_confirmed_at=now(),banned_until=now()+interval '1 hour' where id=$1",
      [admin],
    )
    await denied(() => create(schedule, admin), /Verified Employee or Admin/)
    await db.query('update auth.users set banned_until=null where id=$1', [admin])
  })
  await test('terminal schedule validates different terminals, active registry records and chronological times', async () => {
    await denied(() => create({ ...schedule, destination_terminal_id: a }))
    await denied(() => create({ ...schedule, destination_terminal_id: c }))
    await denied(() => create({ ...schedule, scheduled_arrival_at: start }))
    await denied(() => create({ ...schedule, origin_terminal_id: id(999) }))
    await save('buses', { ...busData, status: 'inactive' }, bus)
    await denied(() => create())
    await save('buses', busData, bus)
  })
  const trip = await create()
  await test('Employee creates a terminal schedule and the server generates the directional route', async () => {
    const t = (await db.query('select * from public.trips where id=$1', [trip])).rows[0]
    assert.equal(t.origin_terminal_id, a)
    assert.equal(t.destination_terminal_id, b)
    assert.equal(
      await value('select route_name from public.routes where id=$1', [t.route_id]),
      'Fixture Alpha → Fixture Beta',
    )
    assert.equal(t.created_by, driver)
  })
  await test('bus and driver overlapping schedules are rejected; boundary-adjacent schedules are allowed', async () => {
    await denied(() => create({ ...schedule, driver_id: other }), /overlapping/i)
    await denied(() => create({ ...schedule, bus_id: bus2 }), /overlapping/i)
    const adjacent = await create({
      ...schedule,
      departure_at: end,
      scheduled_arrival_at: new Date(Date.parse(end) + 3600000).toISOString(),
    })
    await as(driver, () => rpc('manage_trip', [adjacent, JSON.stringify({ status: 'cancelled' })]))
  })
  await test('other Employees cannot modify a schedule they neither created nor drive', async () => {
    await as(other, () =>
      denied(
        () => rpc('manage_trip', [trip, JSON.stringify({ ...schedule, status: 'cancelled' })]),
        /creating or assigned/,
      ),
    )
  })
  await test('Admin cannot overwrite an Employee-created schedule it does not own', async () => {
    await as(admin, () =>
      denied(() => rpc('manage_trip', [trip, JSON.stringify(schedule)]), /creating or assigned/),
    )
    await as(admin, () => denied(() => rpc('cancel_schedule', [trip]), /creating or assigned/))
  })
  await test('only the assigned active Employee can start or publish location', async () => {
    await as(other, () =>
      denied(() => rpc('manage_trip', [trip, JSON.stringify({ status: 'active' })])),
    )
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [driver])
    await as(driver, () =>
      denied(() => rpc('manage_trip', [trip, JSON.stringify({ status: 'active' })])),
    )
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [driver])
    await as(driver, () => rpc('manage_trip', [trip, JSON.stringify({ status: 'active' })]))
  })
  await test('public feed and authoritative terminal ETA context require no passenger login and expose no account data', async () => {
    const feed = await as(null, () => rpc('public_feed'), 'anon')
    assert.equal(feed.terminals.length, 3)
    assert.ok(feed.trips.some((t) => t.id === trip))
    assert.ok(!JSON.stringify(feed).includes('encrypted_password'))
    assert.ok(!JSON.stringify(feed).includes('pickup'))
    assert.ok(
      !Object.hasOwn(
        feed.trips.find((t) => t.id === trip),
        'driver_id',
      ),
    )
    const context = await as(null, () => rpc('terminal_eta_context', [trip]), 'anon')
    assert.equal(context.destination.id, b)
    assert.equal(context.destination.latitude, 13.23)
  })
  await test('Admin cannot archive an active terminal or change its coordinates; referenced history prevents deletion', async () => {
    await as(admin, () => denied(() => rpc('archive_terminal', [b]), /active terminal/))
    await denied(() =>
      save(
        'terminals',
        {
          name: 'Fixture Beta',
          address: 'Software fixture B',
          latitude: 13.231,
          longitude: 120.59,
          status: 'active',
        },
        b,
      ),
    )
    await as(admin, () => denied(() => rpc('admin_delete', ['terminals', a])))
  })
  await test('GPS and samples cannot be forged by passengers, unassigned staff or direct table writes', async () => {
    for (const actor of [user, other, admin])
      await as(actor, () => denied(() => rpc('publish_location', [trip, 13.22, 120.59, 30, 3])))
    await as(driver, () =>
      denied(() =>
        db.query(
          'insert into public.bus_location(trip_id,latitude,longitude)values($1,13.22,120.59)',
          [trip],
        ),
      ),
    )
    await as(driver, () =>
      denied(() =>
        rpc('record_terminal_observation', [trip, new Date().toISOString(), 1000, 3, null]),
      ),
    )
  })
  await test('arrival cannot be completed or confirmed solely by a button click', async () => {
    await as(driver, () =>
      denied(
        () => rpc('manage_trip', [trip, JSON.stringify({ status: 'completed' })]),
        /Verify terminal/,
      ),
    )
    await as(driver, () =>
      denied(
        () => rpc('manage_trip', [trip, JSON.stringify({ status: 'arrived' })]),
        /verified terminal/,
      ),
    )
    await as(driver, () =>
      denied(
        () => rpc('confirm_terminal_arrival', [trip, 'Software fixture has no GPS evidence']),
        /fresh accurate GPS/,
      ),
    )
  })
  await test('assigned driver publishes exactly one latest location and collection needs no passenger or request', async () => {
    await as(driver, () => rpc('publish_location', [trip, 13.22, 120.59, 30, 3]))
    await db.query(
      "update public.bus_location set updated_at=now()-interval '70 seconds' where trip_id=$1",
      [trip],
    )
    const stamp = await value('select updated_at from public.bus_location where trip_id=$1', [trip])
    const result = await as(
      null,
      () => rpc('record_terminal_observation', [trip, stamp, 1112, 3, null]),
      'service_role',
    )
    assert.equal(result.status, 'recorded')
    assert.equal(
      (
        await as(
          null,
          () => rpc('record_terminal_observation', [trip, stamp, 1112, 3, null]),
          'service_role',
        )
      ).status,
      'throttled',
    )
    assert.equal(
      await value('select count(*) from public.bus_location where trip_id=$1', [trip]),
      1,
    )
    assert.equal(
      await value('select sample_state from public.eta_training_samples where trip_id=$1', [trip]),
      'pending',
    )
  })
  await test('passing the terminal at speed does not prove arrival; stopped dwell verifies historical labels', async () => {
    await db.query(
      "update public.bus_location set latitude=13.23,speed_kmh=30,updated_at=now()-interval '35 seconds' where trip_id=$1",
      [trip],
    )
    assert.equal(
      await value('select actual_arrival_at from public.trips where id=$1', [trip]),
      null,
    )
    await db.query(
      "update public.bus_location set speed_kmh=0,updated_at=now()-interval '32 seconds' where trip_id=$1",
      [trip],
    )
    await db.query('update public.bus_location set speed_kmh=0,updated_at=now() where trip_id=$1', [
      trip,
    ])
    assert.equal(await value('select status from public.trips where id=$1', [trip]), 'arrived')
    const sample = (
      await db.query('select * from public.eta_training_samples where trip_id=$1', [trip])
    ).rows[0]
    assert.equal(sample.sample_state, 'verified')
    assert.ok(Number(sample.actual_remaining_minutes) > 0)
    assert.equal(
      await value(
        "select count(*) from private.operations_audit where event='terminal_arrival_gps' and trip_id=$1",
        [trip],
      ),
      1,
    )
  })
  await test('verified arrival can be completed by the assigned Employee and retains usable samples', async () => {
    await as(driver, () => rpc('manage_trip', [trip, JSON.stringify({ status: 'completed' })]))
    const exported = (
      await db.query(await readFile(new URL('./ai/export-samples.sql', import.meta.url), 'utf8'))
    ).rows
    assert.equal(exported.length, 1)
    assert.equal(exported[0].destination_terminal_id, b)
    const status = await as(admin, () => rpc('eta_ai_status'))
    assert.equal(status.verified_arrivals, 1)
    assert.equal(status.completed_trips, 1)
    assert.equal(status.prediction_target, 'destination_terminal')
  })
  await test('AI monitoring and the essential arrival audit are Admin-only', async () => {
    const status = await as(admin, () => rpc('eta_ai_status'))
    assert.equal(status.verified_arrivals, 1)
    await as(driver, () => denied(() => rpc('eta_ai_status')))
    await as(user, () => denied(() => db.query('select * from private.operations_audit')))
  })
  await test('archiving a terminal preserves records but prevents new schedules; restoration permits it again', async () => {
    await as(admin, () => rpc('archive_terminal', [b]))
    assert.equal(await value('select status from public.terminals where id=$1', [b]), 'inactive')
    await denied(() => create())
    await save(
      'terminals',
      {
        name: 'Fixture Beta',
        address: 'Software fixture B',
        latitude: 13.23,
        longitude: 120.59,
        status: 'active',
      },
      b,
    )
    assert.equal(await value('select archived_at from public.terminals where id=$1', [b]), null)
  })
  async function observationFixture(speed = 30, accuracy = 3) {
    const target = await create()
    await as(driver, () => rpc('manage_trip', [target, JSON.stringify({ status: 'active' })]))
    await db.query(
      "insert into public.bus_location(trip_id,latitude,longitude,speed_kmh,accuracy_m,updated_at) values($1,13.22,120.59,$2,$3,now()-interval '80 seconds')",
      [target, speed, accuracy],
    )
    const stamp = await value('select updated_at from public.bus_location where trip_id=$1', [
      target,
    ])
    const result = await as(
      null,
      () => rpc('record_terminal_observation', [target, stamp, 1112, 3, null]),
      'service_role',
    )
    return { target, result }
  }
  await test('a GPS reporting gap invalidates pending labels instead of inventing travel through the gap', async () => {
    const { target } = await observationFixture()
    await db.query(
      "update public.bus_location set updated_at=now()+interval '12 seconds' where trip_id=$1",
      [target],
    )
    const sample = (
      await db.query('select * from public.eta_training_samples where trip_id=$1', [target])
    ).rows[0]
    assert.equal(sample.sample_state, 'rejected')
    assert.equal(sample.rejection_reason, 'gps_gap_or_jump')
    assert.equal(sample.actual_arrival_at, null)
    await db.query("update public.trips set status='cancelled' where id=$1", [target])
  })
  await test('insufficient GPS accuracy is rejected with a diagnostic reason and never becomes a label', async () => {
    const { target, result } = await observationFixture(30, 50)
    assert.equal(result.status, 'rejected')
    assert.equal(result.reason, 'gps_inaccurate')
    await db.query(
      "update public.bus_location set latitude=13.23,speed_kmh=0,accuracy_m=3,updated_at=now()-interval '35 seconds' where trip_id=$1",
      [target],
    )
    await db.query('update public.bus_location set updated_at=now() where trip_id=$1', [target])
    assert.equal(await value('select status from public.trips where id=$1', [target]), 'arrived')
    assert.equal(
      await value('select actual_arrival_at from public.eta_training_samples where trip_id=$1', [
        target,
      ]),
      null,
    )
    await as(driver, () => rpc('manage_trip', [target, JSON.stringify({ status: 'completed' })]))
  })
  await test('manual terminal confirmation requires consecutive GPS dwell evidence and records the assigned actor', async () => {
    const { target } = await observationFixture(null)
    await db.query(
      "update public.bus_location set latitude=13.23,speed_kmh=null,updated_at=now()-interval '35 seconds' where trip_id=$1",
      [target],
    )
    await db.query('update public.bus_location set updated_at=now() where trip_id=$1', [target])
    assert.equal(await value('select status from public.trips where id=$1', [target]), 'active')
    await as(other, () =>
      denied(() => rpc('confirm_terminal_arrival', [target, 'Fixture confirmed stop'])),
    )
    await as(driver, () =>
      rpc('confirm_terminal_arrival', [
        target,
        'Fixture: actual stationary terminal stop confirmed',
      ]),
    )
    assert.equal(
      await value('select arrival_method from public.trips where id=$1', [target]),
      'employee_confirmed',
    )
    assert.equal(
      await value(
        "select actor_id from private.operations_audit where trip_id=$1 and event='terminal_arrival_confirmed'",
        [target],
      ),
      driver,
    )
    assert.equal(
      await value('select sample_state from public.eta_training_samples where trip_id=$1', [
        target,
      ]),
      'verified',
    )
    await as(driver, () => rpc('manage_trip', [target, JSON.stringify({ status: 'completed' })]))
  })
  await test('a bus or terminal made inactive after scheduling cannot start a new service trip', async () => {
    const target = await create()
    await save('buses', { ...busData, status: 'inactive' }, bus)
    await as(driver, () =>
      denied(
        () => rpc('manage_trip', [target, JSON.stringify({ status: 'active' })]),
        /active bus/,
      ),
    )
    await save('buses', busData, bus)
    await as(admin, () => rpc('archive_terminal', [b]))
    await as(driver, () =>
      denied(
        () => rpc('manage_trip', [target, JSON.stringify({ status: 'active' })]),
        /active registered terminals/,
      ),
    )
    await save(
      'terminals',
      {
        name: 'Fixture Beta',
        address: 'Software fixture B',
        latitude: 13.23,
        longitude: 120.59,
        status: 'active',
      },
      b,
    )
    await as(driver, () => rpc('manage_trip', [target, JSON.stringify({ status: 'cancelled' })]))
  })
  await test('browser roles have no sample writer grants and all exposed application tables have RLS', async () => {
    assert.equal(
      await value(
        "select has_function_privilege('authenticated','public.record_terminal_observation(uuid,timestamptz,numeric,numeric,text)','execute')",
      ),
      false,
    )
    assert.equal(
      await value(
        "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity",
      ),
      0,
    )
  })
  await test('authorized upcoming cancellation preserves history and rejects other roles and active/completed trips', async () => {
    const target = await create()
    const before = await value('select to_jsonb(t) from public.trips t where id=$1', [target])
    for (const actor of [user, admin, other])
      await as(actor, () => denied(() => rpc('cancel_schedule', [target])))
    await as(driver, () => rpc('cancel_schedule', [target]))
    const after = await value('select to_jsonb(t) from public.trips t where id=$1', [target])
    assert.deepEqual(after, { ...before, status: 'cancelled' })
    await as(driver, () => denied(() => rpc('cancel_schedule', [target]), /upcoming/))
    const active = await create()
    await as(driver, () => rpc('manage_trip', [active, JSON.stringify({ status: 'active' })]))
    await as(driver, () => denied(() => rpc('cancel_schedule', [active]), /upcoming/))
    await as(driver, () =>
      denied(
        () => rpc('manage_trip', [active, JSON.stringify({ status: 'cancelled' })]),
        /protected/,
      ),
    )
    await db.query("update public.trips set status='completed' where id=$1", [active])
    await as(driver, () => denied(() => rpc('cancel_schedule', [active]), /protected/))
  })
  await test('unconfirmed accounts cannot read profiles, edit names or operate schedules even with an old JWT', async () => {
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [driver])
    await as(driver, async () => {
      assert.equal((await rpc('public_feed')) instanceof Object, true)
      assert.equal(await value('select private.current_role()'), null)
      assert.equal((await db.query('select * from public.profiles')).rows.length, 0)
      assert.equal(
        (
          await db.query(
            "update public.profiles set first_name='Unverified' where id=$1 returning id",
            [driver],
          )
        ).rows.length,
        0,
      )
      await denied(() => rpc('cancel_schedule', [id(30)]), /Verified Employee or Admin access/)
      await denied(() => rpc('manage_trip', [null, JSON.stringify(schedule)]), /Verified Employee or Admin access/)
    })
    await db.query('update auth.users set email_confirmed_at=now() where id=$1', [driver])
  })
  await testTripAlerts({ db, test, as, value, denied, admin, user, driver })
  await testTerminalRoles({ db, test, as, value, denied, admin, user, driver })
  await testTerminalInsights({ db, test, as, value, denied, admin, user, driver })
  console.log(
    `\n${passed} terminal-system PostgreSQL checks passed. Software fixtures are not production training data.`,
  )
} finally {
  await db.close()
}
