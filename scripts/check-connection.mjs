// Read-only production configuration and API signature checks.
const url = process.env.VITE_SUPABASE_URL,
  key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) throw new Error('Configure the public Supabase URL and publishable key first.')
const zero = '00000000-0000-4000-8000-000000000000'
const probes = [
  ['Auth settings', '/auth/v1/settings', undefined, false],
  ['Public terminal feed', '/rest/v1/rpc/public_feed', {}, false],
  ['Dashboard route columns', '/rest/v1/routes?select=*&limit=0', undefined, false],
  ['Public terminal context', '/rest/v1/rpc/terminal_eta_context', { p_trip: zero }, false],
  [
    'Admin terminal registry',
    '/rest/v1/rpc/admin_save',
    { p_entity: 'terminals', p_id: null, p_data: {} },
    true,
  ],
  ['Employee scheduling', '/rest/v1/rpc/manage_trip', { p_id: null, p_data: {} }, true],
  ['Employee schedule cancellation', '/rest/v1/rpc/cancel_schedule', { p_trip: zero }, true],
  [
    'Admin role management',
    '/rest/v1/rpc/admin_update_user',
    {
      p_user: zero,
      p_first_name: null,
      p_last_name: null,
      p_role: 'employee',
      p_confirm_admin: false,
      p_expected_role: 'user',
    },
    true,
  ],
  ['Admin role history', '/rest/v1/rpc/role_change_history', { p_limit: 1 }, true],
  ['Admin AI status', '/rest/v1/rpc/eta_ai_status', {}, true],
  ['Staff terminal insights', '/rest/v1/rpc/terminal_insight_status', {}, true],
  ['Protected terminal counts', '/rest/v1/rpc/record_terminal_hour', {p_terminal:zero,p_hour:null,p_boardings:0,p_confirm_real:false}, true],
  [
    'Assigned terminal collection',
    '/rest/v1/rpc/terminal_collection_authorized',
    { p_trip: zero },
    true,
  ],
  [
    'Service-only observations',
    '/rest/v1/rpc/record_terminal_observation',
    { p_trip: zero, p_observed: null, p_distance: null, p_minutes: null, p_reason: null },
    true,
  ],
]
const results = await Promise.allSettled(
  probes.map(async ([name, path, body, denied]) => {
    const result = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    })
    const json = await result.json()
    if (denied && ![401, 403].includes(result.status))
      throw new Error(`${name}: expected denied access, received ${result.status}`)
    if (denied && json.code !== '42501')
      throw new Error(`${name}: protected RPC signature was not resolved`)
    if (!denied && !result.ok) throw new Error(`${name}: HTTP ${result.status}`)
    if (name === 'Auth settings' && json.mailer_autoconfirm !== false)
      throw new Error('Email confirmation must be enforced by Supabase Auth')
    if (name === 'Public terminal feed' && !Array.isArray(json.terminals))
      throw new Error('Terminal schema is not deployed')
    return `${name}: OK${denied ? ' (guest denied)' : ''}`
  }),
)
for (const result of results) {
  if (result.status === 'fulfilled') console.log(result.value)
  else {
    console.error(result.reason.message)
    process.exitCode = 1
  }
}
const edge = url + '/functions/v1/predict-eta'
for (const authorization of [undefined,'Bearer invalid-software-probe']) {
  const result=await fetch(url+'/functions/v1/terminal-insights',{method:'POST',headers:{apikey:key,'Content-Type':'application/json',...(authorization?{Authorization:authorization}:{})},body:JSON.stringify({terminal_id:zero}),signal:AbortSignal.timeout(20000)})
  if(result.status!==401)throw new Error(`Terminal insights must reject missing/invalid sessions; received ${result.status}`)
}
console.log('Terminal insight Edge authentication: OK (missing/invalid sessions denied)')
for (const [name, body, expected] of [
  ['Public prediction', { trip_id: zero }, 404],
  ['Private AI status', { action: 'status' }, 401],
  [
    'Untrusted destination rejection',
    { trip_id: zero, destination_latitude: 0, destination_longitude: 0 },
    400,
  ],
]) {
  try {
    const result = await fetch(edge, {
        method: 'POST',
        headers: { apikey: key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      }),
      data = await result.json()
    if (result.status !== expected || data.source !== 'unavailable')
      throw new Error(
        `Expected ${expected} and explicit unavailable source, received ${result.status}`,
      )
    console.log(`${name}: OK (${result.status})`)
  } catch (e) {
    console.error(`${name}: ${e.message}`)
    process.exitCode = 1
  }
}
