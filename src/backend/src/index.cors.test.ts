import { describe, it, expect } from 'vitest';
import app from './index';

const env = {
  ALLOWED_ORIGINS: 'https://growth.webaura.co.zw,https://webaura-growth-frontend-staging.ngaatendwew.workers.dev,http://localhost:5173,http://localhost:5174',
  JWT_SECRET: 'test-secret',
};

describe('CORS', () => {
  it('allows approved custom domain', async () => {
    const res = await app.request('https://example.test/health', {
      headers: { Origin: 'https://growth.webaura.co.zw' },
    }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://growth.webaura.co.zw');
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
  });

  it('allows approved staging workers frontend', async () => {
    const res = await app.request('https://example.test/health', {
      headers: { Origin: 'https://webaura-growth-frontend-staging.ngaatendwew.workers.dev' },
    }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://webaura-growth-frontend-staging.ngaatendwew.workers.dev');
  });

  it('rejects unapproved origin (no allow-origin header)', async () => {
    const res = await app.request('https://example.test/health', {
      headers: { Origin: 'https://evil.example.com' },
    }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('handles OPTIONS preflight for approved origin', async () => {
    const res = await app.request('https://example.test/api/v1/auth/login', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://growth.webaura.co.zw',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type,Authorization',
      },
    }, env);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://growth.webaura.co.zw');
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    expect(res.headers.get('access-control-allow-methods')).toContain('OPTIONS');
    expect((res.headers.get('access-control-allow-headers') || '').toLowerCase()).toContain('content-type');
    expect((res.headers.get('access-control-allow-headers') || '').toLowerCase()).toContain('authorization');
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');
  });
});
