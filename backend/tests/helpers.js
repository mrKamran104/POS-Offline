/**
 * Shared helpers for backend API integration tests.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../createApp.js';

export async function createTestApp() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payilo-api-test-'));
  // Web/dev path — license middleware must not block.
  const prevDesktop = process.env.IS_DESKTOP;
  process.env.IS_DESKTOP = '0';

  const handle = await createApp({
    dataDir,
    serveStatic: false,
    APP_VERSION: 'test',
  });

  return {
    ...handle,
    request: () => request(handle.app),
    async cleanup() {
      await handle.close();
      if (prevDesktop === undefined) delete process.env.IS_DESKTOP;
      else process.env.IS_DESKTOP = prevDesktop;
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export async function setupShop(agent, overrides = {}) {
  const body = {
    email: 'admin@test.local',
    password: 'testpass123',
    fullName: 'Test Admin',
    companyName: 'Test Shop',
    phone: '03001234567',
    ...overrides,
  };
  const res = await agent.post('/api/auth/setup').send(body);
  return { res, body };
}

export function authHeaders(token) {
  return { 'X-Session-Token': token };
}
