import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTillLimitMiddleware, maxTillsFromGate, seedMainTill } from '../lanTills.js';
import { createTillProof, TILL_PROOF_HEADERS } from '../tillProof.js';

function mockReq({ deviceId, remote = '192.168.1.20', path = '/products', headers = {} } = {}) {
  return {
    path,
    url: path,
    headers: {
      ...(deviceId ? { 'x-pos-device-id': deviceId } : {}),
      ...headers,
    },
    socket: { remoteAddress: remote },
  };
}

function proofHeaders(deviceId, fp, pepper = process.env.LICENSE_APP_PEPPER) {
  const ts = Math.floor(Date.now() / 1000);
  return {
    [TILL_PROOF_HEADERS.fingerprint]: fp,
    [TILL_PROOF_HEADERS.ts]: String(ts),
    [TILL_PROOF_HEADERS.proof]: createTillProof(deviceId, fp, ts, pepper),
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
    // Unpackaged by default — HMAC till proof is required only when packaged.
    process.env.ELECTRON_IS_PACKAGED = '0';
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

  it('concurrent till registration cannot exceed maxTills', async () => {
    seedMainTill(dataDir, 'main-pc-1');
    const mw = createTillLimitMiddleware(dataDir, () => 2);

    const run = (deviceId) =>
      new Promise((resolve) => {
        const res = {
          status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }),
        };
        mw(mockReq({ deviceId }), res, () => resolve({ status: 200 }));
      });

    // One seat left (main already registered). Two new tills race for it.
    const results = await Promise.all([run('till-race-a'), run('till-race-b')]);
    const ok = results.filter((r) => r.status === 200);
    const denied = results.filter((r) => r.status === 403);
    expect(ok).toHaveLength(1);
    expect(denied).toHaveLength(1);
    expect(denied[0].body.code).toBe('TILL_LIMIT');
  });

  it('packaged builds require till HMAC proof on LAN', async () => {
    process.env.ELECTRON_IS_PACKAGED = '1';
    process.env.LICENSE_APP_PEPPER = 'custom-release-pepper-32chars!!';
    seedMainTill(dataDir, 'main-pc-1');
    const mw = createTillLimitMiddleware(dataDir, () => 2);
    const fp = 'b'.repeat(64);

    const missing = await new Promise((resolve) => {
      const res = { status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }) };
      mw(mockReq({ deviceId: 'till-2' }), res, () => resolve({ status: 200 }));
    });
    expect(missing.status).toBe(403);
    expect(missing.body.code).toBe('TILL_PROOF');

    const ok = await new Promise((resolve) => {
      const res = { status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }) };
      mw(
        mockReq({
          deviceId: 'till-2',
          headers: proofHeaders('till-2', fp, process.env.LICENSE_APP_PEPPER),
        }),
        res,
        () => resolve({ status: 200 })
      );
    });
    expect(ok.status).toBe(200);
  });

  it('rejects same deviceId with a different fingerprint (identity spoof)', async () => {
    process.env.ELECTRON_IS_PACKAGED = '1';
    process.env.LICENSE_APP_PEPPER = 'custom-release-pepper-32chars!!';
    seedMainTill(dataDir, 'main-pc-1');
    const mw = createTillLimitMiddleware(dataDir, () => 3);
    const fpA = 'c'.repeat(64);
    const fpB = 'd'.repeat(64);

    const first = await new Promise((resolve) => {
      const res = { status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }) };
      mw(
        mockReq({
          deviceId: 'till-bound',
          headers: proofHeaders('till-bound', fpA, process.env.LICENSE_APP_PEPPER),
        }),
        res,
        () => resolve({ status: 200 })
      );
    });
    expect(first.status).toBe(200);

    const spoof = await new Promise((resolve) => {
      const res = { status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }) };
      mw(
        mockReq({
          deviceId: 'till-bound',
          headers: proofHeaders('till-bound', fpB, process.env.LICENSE_APP_PEPPER),
        }),
        res,
        () => resolve({ status: 200 })
      );
    });
    expect(spoof.status).toBe(403);
    expect(spoof.body.code).toBe('TILL_IDENTITY');
  });
});
