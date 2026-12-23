import { applyD1Migrations, env } from 'cloudflare:test';
import { afterEach, vi } from 'vitest';

await applyD1Migrations(env.WEBAURA_DB, env.TEST_MIGRATIONS);
afterEach(() => vi.unstubAllGlobals());
