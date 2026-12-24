import { decode, sign } from 'hono/jwt';
import { describe, expect, test } from 'vitest';
import { app } from '../src/index';
import { addMember, call, db, env, newOwner } from './helpers';

describe('accounts and sessions', () => {
  test('register, log in, refresh, log out', async () => {
    const owner = await newOwner('Kwik Quote');
    const me = await call('GET', '/auth/me', owner.token);
    expect(me.body.user).toMatchObject({ tenantId: owner.tenantId, role: 'owner', memberships: [{ role: 'owner', tenantName: 'Kwik Quote' }] });

    const login = await call('POST', '/auth/login', null, { email: owner.email.toUpperCase(), password: 'correct horse' });
    expect(login.status).toBe(200);
    expect(login.body.user.tenantId).toBe(owner.tenantId);
    expect(JSON.stringify(login.body)).not.toContain('pbkdf2');

    const refreshed = await call('POST', '/auth/refresh', login.body.token);
    expect((await call('GET', '/prospects', refreshed.body.token)).status).toBe(200);

    await call('POST', '/auth/logout', refreshed.body.token);
    expect((await call('GET', '/auth/me', login.body.token)).status).toBe(401);
    expect((await call('GET', '/auth/me', owner.token)).status).toBe(200);
  });

  test('accepts a password hash created by the version now live', async () => {
    // pbkdf2-sha256$100000$salt$hash, derived independently of our own code.
    const salt = new Uint8Array(16).fill(7);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('old password'), 'PBKDF2', false, ['deriveBits']);
    const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100_000 }, key, 256));
    const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
    await db.prepare("INSERT INTO users (id, email, password_hash, first_name, last_name) VALUES ('live-user', 'Live@Example.com', ?, 'L', 'U')").bind(`pbkdf2-sha256$100000$${b64(salt)}$${b64(hash)}`).run();
    expect((await call('POST', '/auth/login', null, { email: 'live@example.com', password: 'old password' })).status).toBe(200);
    expect((await call('POST', '/auth/login', null, { email: 'live@example.com', password: 'wrong' })).status).toBe(401);
  });

  test('unknown email and wrong password look the same', async () => {
    const owner = await newOwner();
    const wrong = await call('POST', '/auth/login', null, { email: owner.email, password: 'nope' });
    const unknown = await call('POST', '/auth/login', null, { email: 'nobody@example.com', password: 'nope' });
    expect(wrong).toEqual(unknown);
  });

  test('repeated guesses are throttled', async () => {
    const owner = await newOwner();
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await call('POST', '/auth/login', null, { email: owner.email, password: 'nope' }, { 'CF-Connecting-IP': '9.9.9.9' })).status);
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    expect(statuses.slice(10)).toEqual([429, 429]);
  });

  test('changing the password ends other sessions but not this one', async () => {
    const owner = await newOwner();
    const other = (await call('POST', '/auth/login', null, { email: owner.email, password: 'correct horse' })).body.token;
    expect((await call('POST', '/auth/password', owner.token, { currentPassword: 'bad', newPassword: 'battery staple' })).status).toBe(400);
    expect((await call('POST', '/auth/password', owner.token, { currentPassword: 'correct horse', newPassword: 'battery staple' })).status).toBe(200);
    expect((await call('GET', '/auth/me', other)).status).toBe(401);
    expect((await call('GET', '/auth/me', owner.token)).status).toBe(200);
    expect((await call('POST', '/auth/login', null, { email: owner.email, password: 'battery staple' })).status).toBe(200);
  });

  test('fails closed when the signing secret is missing or short', async () => {
    const owner = await newOwner();
    for (const secret of ['', 'short']) {
      const response = await app.fetch(new Request('http://test/api/v1/auth/me', { headers: { Authorization: `Bearer ${owner.token}` } }), { ...env, JWT_SECRET: secret });
      expect(response.status).toBe(503);
    }
  });

  test('every tenant route needs a token', async () => {
    for (const path of ['/prospects', '/tenants', '/operations', '/content/items', '/integrations', '/agents/runs', '/dashboard/stats']) {
      expect((await call('GET', path)).status, path).toBe(401);
      expect((await call('GET', path, 'garbage')).status, path).toBe(401);
    }
  });
});

describe('roles', () => {
  test('are read from the database on every request', async () => {
    const owner = await newOwner();
    const manager = await addMember(owner, 'manager');
    const { member } = { member: await db.prepare('SELECT id FROM memberships WHERE user_id = ?').bind(manager.userId).first<string>('id') };
    expect((await call('GET', '/prospects', manager.token)).status).toBe(200);
    await call('PATCH', `/tenants/members/${member}`, owner.token, { status: 'inactive' });
    expect((await call('GET', '/prospects', manager.token)).status).toBe(403);
  });

  test('an invitation does nothing until the invited person accepts it', async () => {
    const owner = await newOwner();
    const guest = await newOwner('Guest Co');
    const invited = await call('POST', '/tenants/members', owner.token, { email: guest.email, role: 'admin' });
    expect((await call('POST', '/auth/switch-tenant', guest.token, { tenantId: owner.tenantId })).status).toBe(403);
    expect((await call('PATCH', `/tenants/members/${invited.body.member.id}`, owner.token, { status: 'active' })).status).toBe(409);
    expect((await call('POST', `/auth/invitations/${invited.body.member.id}/accept`, owner.token)).status).toBe(404);
    expect((await call('GET', '/auth/me', guest.token)).body.user.invitations).toHaveLength(1);
    expect((await call('POST', `/auth/invitations/${invited.body.member.id}/accept`, guest.token)).body.user.role).toBe('admin');
  });

  test('an invitation cannot be forced through by switching it off and on', async () => {
    const owner = await newOwner();
    const guest = await newOwner('Guest Co');
    const { member } = (await call('POST', '/tenants/members', owner.token, { email: guest.email, role: 'employee' })).body;
    expect((await call('PATCH', `/tenants/members/${member.id}`, owner.token, { status: 'inactive' })).status).toBe(409);
    await call('PATCH', `/tenants/members/${member.id}`, owner.token, { status: 'active' });
    expect((await call('POST', '/auth/switch-tenant', guest.token, { tenantId: owner.tenantId })).status).toBe(403);
  });

  test('an admin cannot touch the owner, another admin, or themself', async () => {
    const owner = await newOwner();
    const admin = await addMember(owner, 'admin');
    const second = await addMember(owner, 'admin');
    const memberId = async (userId: string) => (await db.prepare('SELECT id FROM memberships WHERE user_id = ? AND tenant_id = ?').bind(userId, owner.tenantId).first<string>('id'))!;
    for (const user of [owner, admin, second]) {
      expect((await call('PATCH', `/tenants/members/${await memberId(user.userId)}`, admin.token, { role: 'employee' })).status).toBe(403);
      expect((await call('DELETE', `/tenants/members/${await memberId(user.userId)}`, admin.token)).status).toBe(403);
    }
    expect((await call('POST', '/tenants/members', admin.token, { email: 'x@example.com', role: 'admin' })).status).toBe(403);
    expect((await call('PATCH', `/tenants/members/${await memberId(second.userId)}`, owner.token, { role: 'owner' })).status).toBe(400);
  });

  test('limit what each role can do', async () => {
    const owner = await newOwner();
    const employee = await addMember(owner, 'employee');
    const approver = await addMember(owner, 'approver');
    const prospect = await call('POST', '/prospects', employee.token, { name: 'P' });
    expect(prospect.status).toBe(201);
    expect((await call('DELETE', `/prospects/${prospect.body.prospect.id}`, employee.token)).status).toBe(403);
    expect((await call('POST', '/integrations', employee.token, { provider: 'x', providerType: 'crm', name: 'x' })).status).toBe(403);
    expect((await call('PATCH', '/tenants', employee.token, { name: 'x' })).status).toBe(403);
    expect((await call('GET', '/tenants/audit', employee.token)).status).toBe(403);
    expect((await call('POST', '/prospects', approver.token, { name: 'P' })).status).toBe(403);
    const item = await call('POST', '/content/items', employee.token, { title: 'T', contentType: 'post', platform: 'facebook', status: 'published' });
    expect(item.body.item.status).toBe('draft');
    expect((await call('POST', `/content/items/${item.body.item.id}/approve`, employee.token)).status).toBe(403);
    expect((await call('POST', `/content/items/${item.body.item.id}/approve`, approver.token)).body.item.status).toBe('approved');
    expect((await call('PATCH', `/content/items/${item.body.item.id}`, employee.token, { title: 'Changed' })).body.item.status).toBe('draft');
  });

  test('only a platform admin can create workspaces or change AI budgets', async () => {
    const owner = await newOwner();
    expect((await call('POST', '/tenants', owner.token, { name: 'N', slug: 'new-one' })).status).toBe(403);
    expect((await call('PUT', `/tenants/${owner.tenantId}/ai-budget`, owner.token, { monthlyUsd: 1000 })).status).toBe(403);
    await db.prepare('UPDATE users SET is_platform_admin = 1 WHERE id = ?').bind(owner.userId).run();
    expect((await call('POST', '/tenants', owner.token, { name: 'N', slug: 'new-one' })).status).toBe(201);
    expect((await call('PUT', `/tenants/${owner.tenantId}/ai-budget`, owner.token, { monthlyUsd: 7 })).status).toBe(200);
    expect((await call('GET', '/tenants/ai-usage', owner.token)).body.limit_usd).toBe(7);
  });
});

describe('platform admin', () => {
  const setAdmin = (userId: string, value: 0 | 1) => db.prepare('UPDATE users SET is_platform_admin = ? WHERE id = ?').bind(value, userId).run();
  const adminCalls = async (token: string, tenantId: string) => [
    (await call('POST', '/tenants', token, { name: 'N', slug: `n-${crypto.randomUUID().slice(0, 8)}` })).status,
    (await call('PUT', `/tenants/${tenantId}/ai-budget`, token, { monthlyUsd: 3 })).status,
  ];

  test('cannot be claimed at registration, in a profile, as a tenant role, or in a signed token', async () => {
    const claims = { isPlatformAdmin: true, is_platform_admin: 1, role: 'platform_admin' };
    const { status, body } = await call('POST', '/auth/register', null, { email: `claim-${crypto.randomUUID()}@example.com`, password: 'correct horse', firstName: 'A', lastName: 'B', tenantName: 'T', ...claims });
    expect(status).toBe(201);
    expect(body.user).toMatchObject({ isPlatformAdmin: false, role: 'owner' });
    await call('PATCH', '/auth/profile', body.token, { firstName: 'A', lastName: 'B', ...claims });
    expect(await db.prepare('SELECT is_platform_admin FROM users WHERE id = ?').bind(body.user.id).first('is_platform_admin')).toBe(0);

    const owner = await newOwner();
    expect((await call('POST', '/tenants/members', owner.token, { email: body.user.email, role: 'platform_admin' })).status).toBe(400);

    const payload = decode(body.token).payload;
    const forged = await sign({ ...payload, ...claims }, env.JWT_SECRET!, 'HS256');
    expect((await call('GET', '/auth/me', forged)).body.user).toMatchObject({ isPlatformAdmin: false, role: 'owner' });
    expect(await adminCalls(forged, body.user.tenantId)).toEqual([403, 403]);
  });

  test('no tenant role is enough, and no login is refused', async () => {
    const owner = await newOwner();
    for (const role of ['admin', 'manager', 'employee', 'approver']) {
      expect(await adminCalls((await addMember(owner, role)).token, owner.tenantId), role).toEqual([403, 403]);
    }
    expect(await adminCalls(owner.token, owner.tenantId)).toEqual([403, 403]);
    expect(await adminCalls('', owner.tenantId)).toEqual([401, 401]);
  });

  test('is read from the database by every auth route, and revoking it works on the same token', async () => {
    const owner = await newOwner();
    const other = await newOwner('Other');
    const invited = await call('POST', '/tenants/members', other.token, { email: owner.email, role: 'employee' });
    await call('POST', `/auth/invitations/${invited.body.member.id}/accept`, owner.token);
    const views = async () => [
      await call('GET', '/auth/me', owner.token),
      await call('POST', '/auth/refresh', owner.token),
      await call('POST', '/auth/login', null, { email: owner.email, password: 'correct horse' }),
      await call('POST', '/auth/switch-tenant', owner.token, { tenantId: other.tenantId }),
    ].map(({ body }) => body.user.isPlatformAdmin);

    await setAdmin(owner.userId, 1);
    expect(await views()).toEqual([true, true, true, true]);
    expect((await call('POST', '/auth/switch-tenant', owner.token, { tenantId: other.tenantId })).body.user.role).toBe('employee');
    expect(await adminCalls(owner.token, owner.tenantId)).toEqual([201, 200]);
    await setAdmin(owner.userId, 0);
    expect(await views()).toEqual([false, false, false, false]);
    expect(await adminCalls(owner.token, owner.tenantId)).toEqual([403, 403]);
  });

  test('does not open a tenant the admin has not joined', async () => {
    const admin = await newOwner();
    const other = await newOwner('Other');
    await setAdmin(admin.userId, 1);
    expect((await call('POST', '/auth/switch-tenant', admin.token, { tenantId: other.tenantId })).status).toBe(403);
    const forged = await sign({ ...decode(admin.token).payload, tenant_id: other.tenantId }, env.JWT_SECRET!, 'HS256');
    for (const path of ['/prospects', '/tenants', '/tenants/members', '/tenants/audit']) expect((await call('GET', path, forged)).status, path).toBe(403);
  });
});

// The first admin is granted by hand, with the statement in docs/deployment.md.
describe('the first platform admin', () => {
  const grant = (userId: string, address: string) =>
    db.prepare('UPDATE users SET is_platform_admin = 1 WHERE id = ? AND lower(email) = ? AND is_platform_admin = 0').bind(userId, address).run();

  test('is one exact account, and can work without any membership', async () => {
    const register = async () => (await call('POST', '/auth/register', null, { email: `first-${crypto.randomUUID()}@example.com`, password: 'correct horse', firstName: 'F', lastName: 'A' })).body;
    const first = await register();
    const second = await register();
    expect(first.user).toMatchObject({ isPlatformAdmin: false, tenantId: null, role: null, memberships: [] });

    expect((await grant(first.user.id, second.user.email)).meta.changes).toBe(0);
    expect((await grant(first.user.id, first.user.email)).meta.changes).toBe(1);
    expect((await grant(first.user.id, first.user.email)).meta.changes).toBe(0);
    expect((await call('GET', '/auth/me', second.token)).body.user.isPlatformAdmin).toBe(false);
    expect((await call('POST', '/tenants', second.token, { name: 'N', slug: 'second-one' })).status).toBe(403);

    // Admin, but still in no tenant: no role appears and tenant data stays closed.
    const { body } = await call('POST', '/auth/login', null, { email: first.user.email, password: 'correct horse' });
    expect(body.user).toMatchObject({ isPlatformAdmin: true, tenantId: null, role: null, memberships: [] });
    const other = await newOwner('Other');
    for (const path of ['/prospects', '/tenants/members', '/integrations', '/operations', '/agents/runs']) expect((await call('GET', path, body.token)).status, path).toBe(400);
    expect((await call('POST', '/auth/switch-tenant', body.token, { tenantId: other.tenantId })).status).toBe(403);
    expect((await call('POST', '/tenants/members', body.token, { email: first.user.email, role: 'admin' })).status).toBe(400);

    // Creating a workspace is what gives the admin a role, and only in that one.
    const created = await call('POST', '/tenants', body.token, { name: 'First', slug: `first-${crypto.randomUUID().slice(0, 8)}` });
    expect(created.status).toBe(201);
    const switched = await call('POST', '/auth/switch-tenant', body.token, { tenantId: created.body.tenant.id });
    expect(switched.body.user).toMatchObject({ isPlatformAdmin: true, role: 'owner', tenantId: created.body.tenant.id });
  });
});

describe('selected tenant', () => {
  test('survives a refresh while the membership is active, and is dropped after', async () => {
    const owner = await newOwner();
    const guest = await newOwner('Guest Co');
    const invited = await call('POST', '/tenants/members', owner.token, { email: guest.email, role: 'manager' });
    await call('POST', `/auth/invitations/${invited.body.member.id}/accept`, guest.token);
    const { token } = (await call('POST', '/auth/switch-tenant', guest.token, { tenantId: owner.tenantId })).body;
    const kept = (await call('POST', '/auth/refresh', token)).body;
    expect(kept.user).toMatchObject({ tenantId: owner.tenantId, role: 'manager' });

    await call('PATCH', `/tenants/members/${invited.body.member.id}`, owner.token, { status: 'inactive' });
    expect((await call('GET', '/prospects', kept.token)).status).toBe(403);
    const reset = (await call('POST', '/auth/refresh', kept.token)).body;
    expect(reset.user).toMatchObject({ tenantId: null, role: null });
    expect((await call('GET', '/prospects', reset.token)).status).toBe(400);
    expect((await call('POST', '/auth/switch-tenant', reset.token, { tenantId: owner.tenantId })).status).toBe(403);
    expect((await call('POST', '/auth/switch-tenant', reset.token, { tenantId: guest.tenantId })).body.user.role).toBe('owner');
  });

  test('an expired or wrongly signed token is refused', async () => {
    const owner = await newOwner();
    const payload = decode(owner.token).payload;
    const past = Math.floor(Date.now() / 1000) - 10;
    for (const token of [await sign({ ...payload, exp: past }, env.JWT_SECRET!, 'HS256'), await sign(payload, 'another-secret-another-secret-1234567', 'HS256')]) {
      expect((await call('GET', '/auth/me', token)).status).toBe(401);
      expect((await call('POST', '/auth/refresh', token)).status).toBe(401);
    }
  });
});

describe('requests', () => {
  test('blank form fields and form-style numbers are accepted', async () => {
    const owner = await newOwner();
    const created = await call('POST', '/prospects', owner.token, { name: 'P', company: '', website: '', industry: '', source: '', status: 'new', leadScore: 0, estimatedValue: '', notes: '' });
    expect(created.body.prospect).toMatchObject({ estimated_value: null, website: null, contacts: [] });
    const updated = await call('PATCH', `/prospects/${created.body.prospect.id}`, owner.token, { estimatedValue: '1500.50' });
    expect(updated.body.prospect.estimated_value).toBe(1500.5);
    expect((await call('GET', '/prospects?search=&status=all', owner.token)).body.prospects).toHaveLength(1);
    expect((await call('PATCH', `/prospects/${created.body.prospect.id}`, owner.token, { website: 'javascript:alert(1)' })).status).toBe(400);
  });

  test('phone numbers must be international, and a new number loses its consent', async () => {
    const owner = await newOwner();
    expect((await call('POST', '/prospects/contacts', owner.token, { firstName: 'A', lastName: 'B', phone: '0771234567' })).status).toBe(400);
    const { contact } = (await call('POST', '/prospects/contacts', owner.token, { firstName: 'A', lastName: 'B', phone: '+263 77 123-4567' })).body;
    expect(contact.phone).toBe('+263771234567');
    expect((await call('POST', `/prospects/contacts/${contact.id}/consent`, owner.token, { whatsappOptIn: true })).status).toBe(400);
    expect((await call('POST', `/prospects/contacts/${contact.id}/consent`, owner.token, { whatsappOptIn: true, source: 'Signed form' })).body.contact.whatsapp_opt_in_at).toBeTruthy();
    expect((await call('PATCH', `/prospects/contacts/${contact.id}`, owner.token, { phone: '+263770000000' })).body.contact.whatsapp_opt_in_at).toBeNull();
  });

  test('credentials are refused in readable integration config', async () => {
    const owner = await newOwner();
    expect((await call('POST', '/integrations', owner.token, { provider: 'x', providerType: 'crm', name: 'x', config: { apiKey: 'abc' } })).status).toBe(400);
  });

  test('internal errors do not leak details', async () => {
    const owner = await newOwner();
    const broken = { ...env, WEBAURA_DB: { prepare() { throw new Error('secret table name'); } } as any };
    const response = await app.fetch(new Request('http://test/api/v1/prospects', { headers: { Authorization: `Bearer ${owner.token}` } }), broken);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret');
  });
});
