import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders } from './helpers.js';

describe('API auth & setup', () => {
  let t;

  beforeAll(async () => {
    t = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('admin-exists is false on fresh DB', async () => {
    const res = await t.request().get('/api/auth/admin-exists');
    expect(res.status).toBe(200);
    expect(res.body.adminExists).toBe(false);
  });

  it('setup creates admin and returns session', async () => {
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user?.email).toBe('admin@test.local');
    expect(res.body.user?.role).toBe('admin');
  });

  it('admin-exists is true after setup', async () => {
    const res = await t.request().get('/api/auth/admin-exists');
    expect(res.status).toBe(200);
    expect(res.body.adminExists).toBe(true);
  });

  it('setup again is rejected', async () => {
    const { res } = await setupShop(t.request(), {
      email: 'other@test.local',
      companyName: 'Other Shop',
    });
    expect(res.status).toBe(400);
  });

  it('login works with setup credentials', async () => {
    const res = await t.request().post('/api/auth/login').send({
      email: 'admin@test.local',
      password: 'testpass123',
    });
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });

  it('login rejects bad password', async () => {
    const res = await t.request().post('/api/auth/login').send({
      email: 'admin@test.local',
      password: 'wrong-password',
    });
    expect(res.status).toBe(401);
  });

  it('/auth/me requires session', async () => {
    const denied = await t.request().get('/api/auth/me');
    expect(denied.status).toBe(401);

    const login = await t.request().post('/api/auth/login').send({
      email: 'admin@test.local',
      password: 'testpass123',
    });
    const me = await t
      .request()
      .get('/api/auth/me')
      .set(authHeaders(login.body.token));
    expect(me.status).toBe(200);
    expect(me.body.user?.email).toBe('admin@test.local');
  });
});
