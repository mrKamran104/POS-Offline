import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTillLimitMiddleware, maxTillsFromGate, seedMainTill } from '../lanTills.js';

function mockReq({ deviceId, remote = '192.168.1.20', path = '/products' } = {}) {
  return {
    path,
    url: path,
    headers: deviceId ? { 'x-pos-device-id': deviceId } : {},
    socket: { remoteAddress: remote },
  };
}

describe('lanTills', () => {
  let dataDir;
  let prevListen;
  let prevDesktop;
  let prevSkip;
  let prevPackaged;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payilo-tills-'));
    prevListen = process.env.POS_LAN_LISTEN;
    prevDesktop = process.env.IS_DESKTOP;
    prevSkip = process.env.LICENSE_SKIP;
    prevPackaged = process.env.ELECTRON_IS_PACKAGED;
    process.env.POS_LAN_LISTEN = '1';
    process.env.IS_DESKTOP = '1';
    delete process.env.LICENSE_SKIP;
    process.env.ELECTRON_IS_PACKAGED = '1';
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
    if (prevListen === undefined) delete process.env.POS_LAN_LISTEN;
    else process.env.POS_LAN_LISTEN = prevListen;
    if (prevDesktop === undefined) delete process.env.IS_DESKTOP;
    else process.env.IS_DESKTOP = prevDesktop;
    if (prevSkip === undefined) delete process.env.LICENSE_SKIP;
    else process.env.LICENSE_SKIP = prevSkip;
    if (prevPackaged === undefined) delete process.env.ELECTRON_IS_PACKAGED;
    else process.env.ELECTRON_IS_PACKAGED = prevPackaged;
  });

  it('defaults max tills to 1', () => {
    expect(maxTillsFromGate(null)).toBe(1);
    expect(maxTillsFromGate({ maxDevices: 2 })).toBe(2);
  });

  it('seeds the main PC then rejects a third till when max is 2', async () => {
    seedMainTill(dataDir, 'main-pc-1', { hostname: 'counter' });
    const mw = createTillLimitMiddleware(dataDir, () => 2);

    const ok = await new Promise((resolve) => {
      const res = { status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }) };
      mw(mockReq({ deviceId: 'till-2' }), res, () => resolve({ status: 200 }));
    });
    expect(ok.status).toBe(200);

    const denied = await new Promise((resolve) => {
      const res = {
        status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }),
      };
      mw(mockReq({ deviceId: 'till-3' }), res, () => resolve({ status: 200 }));
    });
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('TILL_LIMIT');
  });

  it('skips loopback so the main UI does not consume a second seat', async () => {
    seedMainTill(dataDir, 'main-pc-1');
    const mw = createTillLimitMiddleware(dataDir, () => 1);
    const result = await new Promise((resolve) => {
      mw(mockReq({ deviceId: 'other', remote: '127.0.0.1' }), {}, () => resolve({ status: 200 }));
    });
    expect(result.status).toBe(200);
  });
});
