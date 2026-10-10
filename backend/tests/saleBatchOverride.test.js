import { describe, it, expect, vi } from 'vitest';
import { assertNonFefoBatchPins, pinRequiredResponse } from '../services/saleBatchOverride.js';

describe('pinRequiredResponse', () => {
  it('includes needsPin and code by default', () => {
    expect(pinRequiredResponse('x')).toEqual({
      error: 'x',
      needsPin: true,
      code: 'MANAGER_PIN_REQUIRED',
    });
  });

  it('omits needsPin when false', () => {
    expect(pinRequiredResponse('denied', { needsPin: false })).toEqual({ error: 'denied' });
  });
});

describe('assertNonFefoBatchPins', () => {
  it('passes when batchMode off', async () => {
    const out = await assertNonFefoBatchPins({
      items: [{ productId: 'p1', batchId: 'b2' }],
      batchMode: false,
      isAdminUser: false,
      stockService: {},
      productsRepository: {},
      authorizeManagerOverride: async () => ({ ok: false }),
    });
    expect(out.ok).toBe(true);
  });

  it('passes when picked batch is FEFO head', async () => {
    const stockService = {
      getSellableHeadBatch: vi.fn(async () => ({ id: 'b1' })),
      getFefoHeadBatch: vi.fn(),
    };
    const out = await assertNonFefoBatchPins({
      items: [{ productId: 'p1', batchId: 'b1' }],
      batchMode: true,
      isAdminUser: false,
      stockService,
      productsRepository: { getById: vi.fn() },
      authorizeManagerOverride: vi.fn(),
    });
    expect(out.ok).toBe(true);
    expect(stockService.getFefoHeadBatch).not.toHaveBeenCalled();
  });

  it('admin may sell non-FEFO without PIN', async () => {
    const stockService = {
      getSellableHeadBatch: vi.fn(async () => ({ id: 'b1' })),
      getFefoHeadBatch: vi.fn(),
    };
    const authorizeManagerOverride = vi.fn();
    const out = await assertNonFefoBatchPins({
      items: [{ productId: 'p1', batchId: 'b9', productName: 'Panadol' }],
      batchMode: true,
      isAdminUser: true,
      stockService,
      productsRepository: { getById: vi.fn() },
      authorizeManagerOverride,
    });
    expect(out.ok).toBe(true);
    expect(authorizeManagerOverride).not.toHaveBeenCalled();
  });

  it('requires manager PIN for non-FEFO batch', async () => {
    const stockService = {
      getSellableHeadBatch: vi.fn(async () => ({ id: 'b1' })),
      getFefoHeadBatch: vi.fn(),
    };
    const productsRepository = {
      getById: vi.fn(async () => ({ name: 'Panadol' })),
    };
    const out = await assertNonFefoBatchPins({
      items: [{ productId: 'p1', batchId: 'b9' }],
      batchMode: true,
      isAdminUser: false,
      stockService,
      productsRepository,
      authorizeManagerOverride: async () => ({ ok: false, needsPin: true }),
    });
    expect(out.ok).toBe(false);
    expect(out.needsPin).toBe(true);
    expect(out.code).toBe('MANAGER_PIN_REQUIRED');
    expect(out.error).toMatch(/Non-FEFO/i);
  });

  it('passes when manager override authorized', async () => {
    const stockService = {
      getSellableHeadBatch: vi.fn(async () => null),
      getFefoHeadBatch: vi.fn(async () => ({ id: 'b1' })),
    };
    const out = await assertNonFefoBatchPins({
      items: [{ productId: 'p1', batchId: 'b9' }],
      batchMode: true,
      isAdminUser: false,
      stockService,
      productsRepository: { getById: vi.fn() },
      authorizeManagerOverride: async () => ({ ok: true }),
    });
    expect(out.ok).toBe(true);
  });
});
