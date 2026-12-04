import assert from 'node:assert/strict'
// Called only inside the isolated PGlite terminal-system suite.
export async function testTerminalRoles({ db, test, as, value, denied, admin, user, driver }) {
  const change = (
    actor,
    target,
    role,
    confirmed = false,
    expected = null,
    first = 'Fixture',
    last = 'Account',
  ) =>
    as(actor, () =>
      db.query('select public.admin_update_user($1,$2,$3,$4,$5,$6)', [
        target,
        first,
        last,
        role,
        confirmed,
        expected,
      ]),
    )
  const roleOf = (uid) => value('select role from public.profiles where id=$1', [uid])
  const auditCount = () => value('select count(*) from private.role_change_audit')
  await test('RLS and column grants prevent every browser role from directly assigning account roles', async () => {
    for (const actor of [user, driver, admin])
      await as(actor, () =>
        denied(() => db.query("update public.profiles set role='admin' where id=$1", [user])),
      )
    await as(user, () =>
      db.query("update public.profiles set first_name='Fixture' where id=$1", [user]),
    )
    assert.equal(await roleOf(user), 'user')
  })
  await test('unconfirmed Admin transitions leave names, role and audit unchanged', async () => {
    const before = await value('select to_jsonb(p) from public.profiles p where id=$1', [user]),
      count = await auditCount()
    await denied(() => change(admin, user, 'admin', false, 'user', 'Changed', 'Name'), /Confirm/)
    assert.deepEqual(
      await value('select to_jsonb(p) from public.profiles p where id=$1', [user]),
      before,
    )
    assert.equal(await auditCount(), count)
  })
  await test('stale, invalid and empty profile changes cannot overwrite another role decision', async () => {
    await denied(() => change(admin, user, 'owner', true))
    await denied(() => change(admin, user, 'employee', false, 'admin'), /changed/)
    await denied(() => change(admin, user, 'employee', false, 'user', ' ', 'Account'))
    assert.equal(await roleOf(user), 'user')
  })
  await test('unverified or banned accounts cannot be granted administrator access', async () => {
    await db.query('update auth.users set email_confirmed_at=null where id=$1', [user])
    await denied(() => change(admin, user, 'admin', true), /Verify/)
    await db.query(
      "update auth.users set email_confirmed_at=now(),banned_until=now()+interval '1 day' where id=$1",
      [user],
    )
    await denied(() => change(admin, user, 'admin', true), /Verify/)
    await db.query('update auth.users set banned_until=null where id=$1', [user])
  })
  await test('an inactive second Admin does not permit removal of the last active Admin', async () => {
    await change(admin, user, 'admin', true, 'user')
    await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1", [user])
    await denied(() => change(admin, admin, 'user', true, 'admin'), /last/i)
    await denied(() => change(user, driver, 'admin', true), /administrator/i)
    await db.query('update auth.users set banned_until=null where id=$1', [user])
  })
  await test('self-demotion removes server privileges immediately without changing credentials', async () => {
    const credentials = await value('select to_jsonb(u) from auth.users u where id=$1', [admin])
    await change(admin, admin, 'user', true, 'admin')
    await as(admin, () =>
      denied(() => db.query("select public.admin_save('terminals',null,'{}')"), /administrator/i),
    )
    assert.deepEqual(
      await value('select to_jsonb(u) from auth.users u where id=$1', [admin]),
      credentials,
    )
    await change(user, admin, 'admin', true, 'user')
    await change(admin, user, 'user', true, 'admin')
  })
  await test('the last Admin cannot be demoted or deleted even through trusted direct SQL', async () => {
    await denied(
      () => db.query("update public.profiles set role='user' where id=$1", [admin]),
      /last/i,
    )
    await denied(() => db.query('delete from public.profiles where id=$1', [admin]), /last/i)
  })
  await test('role history is Admin-only and cannot be forged through browser table writes', async () => {
    const audit = await as(admin, () => value('select public.role_change_history(100)'))
    assert.ok(audit.length > 0)
    assert.ok(!JSON.stringify(audit).includes('encrypted_password'))
    for (const actor of [user, driver])
      await as(actor, () => denied(() => db.query('select public.role_change_history(100)')))
    await as(admin, () => denied(() => db.query('delete from private.role_change_audit')))
  })
  await test('a name-only save does not fabricate a role-change audit entry', async () => {
    const before = await auditCount()
    await change(admin, user, 'user', false, 'user', 'Fixture', 'Visitor')
    assert.equal(await auditCount(), before)
  })
}
