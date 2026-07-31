import { describe, expect, it } from 'vitest';
import {
  checkPosExpirySaleForDate,
  getExpiryStatus,
  isExpiredProduct,
  getPosExpiryBlockReason,
} from '@/lib/expiry';

const TODAY = '2026-07-31';

describe('expiry — status', () => {
  it('marks past dates expired', () => {
    expect(getExpiryStatus('2026-06-01', 30, TODAY)).toEqual({ status: 'expired', days: expect.any(Number) });
    expect(isExpiredProduct('2026-06-01', TODAY)).toBe(true);
  });

  it('marks within warn window as soon', () => {
    expect(getExpiryStatus('2026-08-10', 30, TODAY).status).toBe('soon');
  });

  it('marks far dates ok', () => {
    expect(getExpiryStatus('2027-01-01', 30, TODAY).status).toBe('ok');
  });

  it('missing expiry is none', () => {
    expect(getExpiryStatus(null, 30, TODAY)).toEqual({ status: 'none', days: null });
  });
});

describe('expiry — POS sale gate', () => {
  it('does not block when enforcement off', () => {
    expect(
      checkPosExpirySaleForDate('Panadol', '2020-01-01', {
        enforceExpiry: false,
        expiryWarnDays: 30,
        today: TODAY,
      })
    ).toEqual({ block: false, warn: null });
  });

  it('blocks expired when enforcement on', () => {
    const r = checkPosExpirySaleForDate('Panadol', '2026-01-01', {
      enforceExpiry: true,
      expiryWarnDays: 30,
      today: TODAY,
    });
    expect(r.block).toBe(true);
    expect(r.blockReason).toBe('expired');
  });

  it('blocks missing expiry when enforcement on', () => {
    expect(getPosExpiryBlockReason(null, true, TODAY)).toBe('missing');
    const r = checkPosExpirySaleForDate('Panadol', null, {
      enforceExpiry: true,
      expiryWarnDays: 30,
      today: TODAY,
    });
    expect(r.block).toBe(true);
    expect(r.blockReason).toBe('missing');
  });

  it('warns on soon-to-expire stock', () => {
    const r = checkPosExpirySaleForDate('Panadol', '2026-08-10', {
      enforceExpiry: true,
      expiryWarnDays: 30,
      today: TODAY,
    });
    expect(r.block).toBe(false);
    expect(r.warn).toMatch(/FEFO|expires/i);
  });
});
