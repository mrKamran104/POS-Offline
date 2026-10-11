import { describe, it, expect } from 'vitest';
import { isSqliteBusyError, withSqliteBusyRetry } from '../sqliteRuntime.js';

describe('sqlite busy retry helpers', () => {
  it('detects common SQLITE_BUSY / lock messages and Prisma codes', () => {
    expect(isSqliteBusyError({ code: 'P1008' })).toBe(true);
    expect(isSqliteBusyError({ code: 'P2024' })).toBe(true);
    expect(isSqliteBusyError({ code: 'P2034' })).toBe(true);
    expect(isSqliteBusyError(new Error('database is locked'))).toBe(true);
    expect(isSqliteBusyError(new Error('SQLITE_BUSY: database is locked'))).toBe(true);
    expect(isSqliteBusyError(new Error('Timeout expired'))).toBe(true);
    expect(isSqliteBusyError(new Error('Unique constraint failed'))).toBe(false);
    expect(isSqliteBusyError(new Error('Insufficient stock'))).toBe(false);
  });

  it('retries busy errors then succeeds', async () => {
    let attempts = 0;
    const client = {
      $extends({ query }) {
        return {
          async run() {
            return query.$allOperations({
              args: {},
              query: async () => {
                attempts += 1;
                if (attempts < 3) {
                  const err = new Error('database is locked');
                  err.code = 'P1008';
                  throw err;
                }
                return { ok: true };
              },
            });
          },
        };
      },
    };

    const extended = withSqliteBusyRetry(client);
    await expect(extended.run()).resolves.toEqual({ ok: true });
    expect(attempts).toBe(3);
  });

  it('does not retry non-busy errors', async () => {
    let attempts = 0;
    const client = {
      $extends({ query }) {
        return {
          async run() {
            return query.$allOperations({
              args: {},
              query: async () => {
                attempts += 1;
                throw new Error('Insufficient stock for item');
              },
            });
          },
        };
      },
    };

    const extended = withSqliteBusyRetry(client);
    await expect(extended.run()).rejects.toThrow(/Insufficient stock/);
    expect(attempts).toBe(1);
  });
});
