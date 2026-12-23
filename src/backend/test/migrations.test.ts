import { applyD1Migrations, env } from 'cloudflare:test';
import { expect, test } from 'vitest';
import { app } from '../src/index';

// setup.ts already migrated an empty database. This replays history as it is in
// production: tables made by hand from the baseline, with data, no migration log.
test('upgrading a live-shaped database keeps every row', async () => {
  const db = env.WEBAURA_DB;
  const { results: objects } = await db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('table','trigger') AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid DESC").all<{ type: string; name: string }>();
  await db.batch([
    ...objects.filter((o) => o.type === 'trigger').map((o) => db.prepare(`DROP TRIGGER ${o.name}`)),
    ...objects.filter((o) => o.type === 'table').map((o) => db.prepare(`DROP TABLE ${o.name}`)),
  ]);
  await db.batch(env.TEST_MIGRATIONS[0].queries.map((query) => db.prepare(query)));

  const time = '2026-12-23 04:30:00';
  await db.batch([
    db.prepare("INSERT INTO tenants (id, name, slug, business_type, created_at, updated_at) VALUES ('ten-1', 'Biz', 'biz', 'other', ?1, ?1)").bind(time),
    db.prepare("INSERT INTO users (id, email, password_hash, first_name, last_name, created_at, updated_at) VALUES ('usr-1', 'One@x.co', 'h', 'A', 'B', ?1, ?1), ('usr-2', 'two@x.co', 'h', 'C', 'D', ?1, ?1)").bind(time),
    db.prepare("INSERT INTO memberships (id, tenant_id, user_id, role, created_at, updated_at) VALUES ('mem-1', 'ten-1', 'usr-1', 'owner', ?1, ?1), ('mem-2', 'ten-1', 'usr-2', 'employee', ?1, ?1)").bind(time),
    db.prepare("INSERT INTO business_profiles (id, tenant_id, name, target_customers, created_at, updated_at) VALUES ('bp-1', 'ten-1', 'Biz', '[\"smes\"]', ?1, ?1)").bind(time),
    db.prepare("INSERT INTO content_items (id, tenant_id, title, content_type, platform, status, created_at, updated_at) VALUES ('ci-1', 'ten-1', 'T', 'post', 'facebook', 'approved', ?1, ?1)").bind(time),
    db.prepare("INSERT INTO integrations (id, tenant_id, provider, provider_type, name, config, created_at, updated_at) VALUES ('int-1', 'ten-1', 'facebook', 'social', 'FB', '{}', ?1, ?1)").bind(time),
    db.prepare("INSERT INTO contacts (id, tenant_id, first_name, last_name, email, created_at, updated_at) VALUES ('con-1', 'ten-1', 'A', 'B', ' Ann@X.co', ?1, ?1), ('con-2', 'ten-1', 'C', 'D', NULL, ?1, ?1)").bind(time),
  ]);

  const health = async () => (await app.request('/health', {}, { WEBAURA_DB: db } as never)).status;
  await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, -1));
  expect(await health()).toBe(503);
  await applyD1Migrations(db, env.TEST_MIGRATIONS);
  expect(await health()).toBe(200);
  await applyD1Migrations(db, env.TEST_MIGRATIONS);

  const counts = await db
    .prepare('SELECT (SELECT COUNT(*) FROM tenants) AS tenants, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM memberships) AS memberships, (SELECT COUNT(*) FROM business_profiles) AS profiles, (SELECT COUNT(*) FROM content_items) AS content, (SELECT COUNT(*) FROM integrations) AS integrations')
    .first();
  expect(counts).toEqual({ tenants: 1, users: 2, memberships: 2, profiles: 1, content: 1, integrations: 1 });
  const user = await db.prepare("SELECT email, password_hash, created_at, is_platform_admin FROM users WHERE id = 'usr-1'").first();
  expect(user).toEqual({ email: 'One@x.co', password_hash: 'h', created_at: '2026-12-23T04:30:00.000Z', is_platform_admin: 0 });
  expect(await db.prepare("SELECT status FROM content_items WHERE id = 'ci-1'").first('status')).toBe('approved');
  expect((await db.prepare('SELECT id, email, email_opt_in_at FROM contacts ORDER BY id').all()).results).toEqual([
    { id: 'con-1', email: 'ann@x.co', email_opt_in_at: null },
    { id: 'con-2', email: null, email_opt_in_at: null },
  ]);
  expect((await db.prepare('PRAGMA foreign_key_check').all()).results).toEqual([]);
});
