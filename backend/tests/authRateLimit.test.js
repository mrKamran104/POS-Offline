import { describe, it, expect, beforeEach } from 'vitest';
import {
  authAttemptStatus,
  clearAuthFailures,
  recordAuthFailure,
} from '../authRateLimit.js';

describe('authRateLimit', () => {
  beforeEach(() => {
    clearAuthFailures('login', 'a@test.com');
    clearAuthFailures('billPin', '1');
  });

  it('locks after 5 failures', () => {
    for (let i = 0; i < 4; i++) {
      const r = recordAuthFailure('login', 'a@test.com');
      expect(r.locked).toBe(false);
    }
    const fifth = recordAuthFailure('login', 'a@test.com');
    expect(fifth.locked).toBe(true);
    expect(authAttemptStatus('login', 'a@test.com').locked).toBe(true);
  });

  it('clears on success path helper', () => {
    recordAuthFailure('billPin', '1');
    clearAuthFailures('billPin', '1');
    expect(authAttemptStatus('billPin', '1').fails).toBe(0);
  });
});
