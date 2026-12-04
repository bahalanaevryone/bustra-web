// Browser-only service fixtures. Never connected to or exported as hosted training data.
import type { Page } from '@playwright/test'
import type { Operations } from '../../src/hooks/useOperations'
import type { PublicFeed, Role } from '../../src/types'
export const ids = {
  admin: '00000000-0000-4000-8000-000000000001',
  employee: '00000000-0000-4000-8000-000000000002',
  user: '00000000-0000-4000-8000-000000000003',
  a: '00000000-0000-4000-8000-000000000010',
  b: '00000000-0000-4000-8000-000000000011',
  bus: '00000000-0000-4000-8000-000000000020',
  route: '00000000-0000-4000-8000-000000000030',
  trip: '00000000-0000-4000-8000-000000000040',
}
export async function mockSystem(
  page: Page,
  role: Role | null = null,
  options: { verified?: boolean; seedSession?: boolean } = {},
) {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.abort())
  const stamp = new Date().toISOString(),
    calls: { name: string; body: any }[] = []
  const records: Operations & { locations: PublicFeed['locations'] } = {
    profiles: [
      {
        id: ids.admin,
        first_name: 'Fixture',
        last_name: 'Admin',
        role: 'admin',
        created_at: stamp,
      },
      {
        id: ids.employee,
        first_name: 'Fixture',
        last_name: 'Operator',
        role: 'employee',
        created_at: stamp,
      },
      {
        id: ids.user,
        first_name: 'Fixture',
        last_name: 'Visitor',
        role: 'user',
        created_at: stamp,
      },
    ],
    terminals: [
      {
        id: ids.a,
        name: 'Fixture Alpha Terminal',
        address: 'Software fixture Alpha address',
        latitude: 13.22,
        longitude: 120.59,
        status: 'active',
        created_at: stamp,
      },
      {
        id: ids.b,
        name: 'Fixture Beta Terminal',
        address: 'Software fixture Beta address',
        latitude: 13.23,
        longitude: 120.59,
        status: 'active',
        created_at: stamp,
      },
    ],
    buses: [
      {
        id: ids.bus,
        plate_number: 'FIXTURE 001',
        name: 'Fixture Bus',
        capacity: 40,
        home_terminal_id: ids.a,
        status: 'active',
        terminal_review_required: false,
      },
    ],
    routes: [
      {
        id: ids.route,
        route_name: 'Fixture Alpha Terminal → Fixture Beta Terminal',
        origin: 'Fixture Alpha Terminal',
        destination: 'Fixture Beta Terminal',
        origin_terminal_id: ids.a,
        destination_terminal_id: ids.b,
        origin_lat: 13.22,
        origin_lng: 120.59,
        destination_lat: 13.23,
        destination_lng: 120.59,
        is_approved: true,
        road_path: [
          [13.22, 120.59],
          [13.23, 120.59],
        ],
      },
    ],
    trips: [
      {
        id: ids.trip,
        bus_id: ids.bus,
        route_id: ids.route,
        origin_terminal_id: ids.a,
        destination_terminal_id: ids.b,
        driver_id: ids.employee,
        created_by: ids.employee,
        departure_at: new Date(Date.now() - 3600000).toISOString(),
        scheduled_arrival_at: new Date(Date.now() + 1800000).toISOString(),
        status: 'active',
        onboard_count: 5,
        terminal_review_required: false,
      },
    ],
    locations: [
      {
        trip_id: ids.trip,
        latitude: 13.221,
        longitude: 120.59,
        accuracy_m: 5,
        speed_kmh: 30,
        updated_at: stamp,
      },
    ],
  }
  const currentId = role
    ? ids[role === 'employee' ? 'employee' : role === 'admin' ? 'admin' : 'user']
    : null
  const user = currentId
    ? {
        id: currentId,
        aud: 'authenticated',
        role: 'authenticated',
        email: 'fixture@example.invalid',
        email_confirmed_at: options.verified === false ? undefined : stamp,
        app_metadata: { provider: 'email' },
        user_metadata: {},
        created_at: stamp,
      }
    : null
  if (user && options.seedSession !== false) {
    const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url'),
      token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.fixture`
    await page.addInitScript(
      ({ token, user }) =>
        localStorage.setItem(
          'sb-gfpremoiypartyvchwzm-auth-token',
          JSON.stringify({
            access_token: token,
            refresh_token: 'fixture-refresh',
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            expires_in: 3600,
            token_type: 'bearer',
            user,
          }),
        ),
      { token, user },
    )
  }
  await page.route('**/*.supabase.co/**', async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      path = url.pathname
    if (path === '/auth/v1/user')
      return r.fulfill({ status: user ? 200 : 401, json: user ?? { message: 'No session' } })
    if (path === '/auth/v1/logout') return r.fulfill({ status: 204 })
    if (path === '/functions/v1/terminal-insights')
      return r.fulfill({
        json: {
          status: 'ok',
          at: req.postDataJSON().at,
          recorded_hours: 0,
          complete_days: 0,
          requirements: { complete_days: 35, training_days: 28, holdout_days: 7 },
          predictions: ['boardings', 'verified_bus_arrivals'].map((target) => ({
            target,
            status: 'untrained',
            count: null,
            reason: 'No evaluated real terminal-hour model is available.',
          })),
        },
      })
    if (path === '/functions/v1/predict-eta') {
      const body = req.postDataJSON()
      calls.push({ name: 'predict-eta', body })
      if (body.action === 'status')
        return r.fulfill({
          json: {
            total_observations: 0,
            verified_arrivals: 0,
            completed_trips: 0,
            incomplete_observations: 0,
            rejected_checks: 0,
            rejection_reasons: {},
            legacy_buses: 0,
            legacy_trips: 0,
            active_trips: [],
            model: {
              status: 'untrained',
              trained: false,
              prediction_available: false,
              version: null,
              trained_at: null,
              metrics: null,
              reason: 'AI model not yet trained. More verified trip observations are required.',
            },
            requirements: {
              minimum_observations: 60,
              minimum_completed_trips: 30,
              minimum_training_trips: 20,
              minimum_holdout_trips: 6,
            },
          },
        })
      if (body.action === 'collect')
        return r.fulfill({ json: { status: 'ok', processed: 1, collection_status: 'recorded' } })
      if (body.action === 'diagnose')
        return r.fulfill({
          json: {
            status: 'ok',
            message: 'Registered terminal destination. Corridor limit: 150 m.',
            route_path: records.routes[0].road_path,
            diagnostics: {
              bus_offset_m: 0,
              destination_offset_m: 0,
              coordinate_order: 'latitude_longitude',
            },
          },
        })
      const fix = records.locations.find((l) => l.trip_id === body.trip_id)
      return r.fulfill({
        json: {
          status: 'ok',
          source: 'approximate',
          minutes: 8,
          road_distance_m: 2500,
          location_updated_at: fix?.updated_at,
          expected_arrival_at: new Date(Date.parse(fix!.updated_at) + 480000).toISOString(),
          message: 'Software routing fixture only.',
        },
      })
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const name = path.split('/').pop()!,
        body = req.postDataJSON()
      calls.push({ name, body })
      if (name === 'public_feed')
        return r.fulfill({
          json: {
            terminals: records.terminals,
            buses: records.buses,
            routes: records.routes,
            trips: records.trips,
            locations: records.locations,
          },
        })
      if (name === 'role_change_history') return r.fulfill({ json: [] })
      if (name === 'operations_report') return r.fulfill({ json: { arrivals: [], audit: [] } })
      if (name === 'record_terminal_hour')
        return r.fulfill({ json: { status: 'recorded', verified_bus_arrivals: 0 } })
      if (name === 'admin_update_user') {
        Object.assign(
          records.profiles.find((p) => p.id === body.p_user)!,
          { first_name: body.p_first_name, last_name: body.p_last_name, role: body.p_role },
        )
        return r.fulfill({ status: 204 })
      }
      if (name === 'admin_save') {
        const table = body.p_entity as 'terminals' | 'buses' | 'routes',
          id = body.p_id ?? '00000000-0000-4000-8000-000000000099'
        const existing = records[table].find((v) => v.id === id)
        if (existing) Object.assign(existing, body.p_data)
        else (records[table] as any[]).push({ id, ...body.p_data, created_at: stamp })
        return r.fulfill({ json: id })
      }
      if (name === 'archive_terminal') {
        Object.assign(
          records.terminals.find((t) => t.id === body.p_id)!,
          { status: 'inactive', archived_at: stamp },
        )
        return r.fulfill({ status: 204 })
      }
      if (name === 'manage_trip') {
        if (body.p_id)
          Object.assign(
            records.trips.find((t) => t.id === body.p_id)!,
            body.p_data,
          )
        else
          records.trips.push({
            ...records.trips[0],
            id: '00000000-0000-4000-8000-000000000098',
            ...body.p_data,
            created_by: currentId,
            terminal_review_required: false,
          })
        return r.fulfill({ json: body.p_id ?? records.trips.at(-1)!.id })
      }
      if (name === 'cancel_schedule') {
        records.trips.find((t) => t.id === body.p_trip)!.status = 'cancelled'
        return r.fulfill({ status: 204 })
      }
      if (name === 'adjust_passengers') {
        records.trips.find((t) => t.id === body.p_trip)!.onboard_count += body.p_delta
        return r.fulfill({ json: records.trips[0].onboard_count })
      }
      if (name === 'publish_location') {
        records.locations = [
          {
            trip_id: body.p_trip,
            latitude: body.p_lat,
            longitude: body.p_lng,
            speed_kmh: body.p_speed,
            accuracy_m: body.p_accuracy,
            updated_at: new Date().toISOString(),
          },
        ]
        return r.fulfill({ status: 204 })
      }
      if (name === 'confirm_terminal_arrival') {
        Object.assign(
          records.trips.find((t) => t.id === body.p_trip)!,
          { status: 'arrived', actual_arrival_at: stamp },
        )
        return r.fulfill({ status: 204 })
      }
      return r.fulfill({ status: 204 })
    }
    const table = path.split('/').pop()! as keyof typeof records
    if (table in records)
      return r.fulfill({
        json:
          table === 'profiles' && url.searchParams.has('id')
            ? records.profiles.find((p) => p.id === currentId)
            : records[table],
      })
    return r.fulfill({ json: {} })
  })
  return { records, calls, currentId }
}
export async function noOverflow(page: Page) {
  if (!(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)))
    throw new Error('Page overflows the viewport')
}
