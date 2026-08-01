import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp } from './helpers.js';

describe('API health & app info', () => {
  let t;

  beforeAll(async () => {
    t = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('GET /api/health returns ok', async () => {
    const res = await t.request().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('GET /api/app/info returns edition metadata', async () => {
    const res = await t.request().get('/api/app/info');
    expect(res.status).toBe(200);
    expect(res.body.appVersion).toBe('test');
    expect(res.body.dbProvider).toBe('sqlite');
    expect(res.body.shopTypeMode).toBeTruthy();
    expect(res.body.productName).toBeTruthy();
  });
});
