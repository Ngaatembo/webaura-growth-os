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
