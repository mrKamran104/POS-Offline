import { describe, expect, it } from 'vitest';
import { ApiError, getErrorMessage, isNetworkError } from './errors';

describe('isNetworkError', () => {
  it('treats ApiError status 0 / NETWORK as network', () => {
    expect(isNetworkError(new ApiError('down', 0, 'NETWORK'))).toBe(true);
    expect(isNetworkError(new ApiError('auth', 401))).toBe(false);
  });

  it('treats browser fetch failures as network', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new TypeError('NetworkError when attempting to fetch resource.'))).toBe(
      true
    );
  });

  it('does not treat unrelated TypeErrors as network', () => {
    expect(isNetworkError(new TypeError('api.login is not a function'))).toBe(false);
    expect(isNetworkError(new TypeError('Cannot read properties of undefined'))).toBe(false);
  });
});

describe('getErrorMessage', () => {
  it('does not remap missing-function TypeError to backend-down hint', () => {
    const msg = getErrorMessage(new TypeError('api.login is not a function'), 'Login failed');
    expect(msg).toBe('api.login is not a function');
    expect(msg).not.toMatch(/Cannot reach the server/);
  });

  it('passes through ApiError message (fetchAPI already sets the hint)', () => {
    expect(
      getErrorMessage(
        new ApiError(
          'Cannot reach the server. Make sure the backend is running and try again.',
          0,
          'NETWORK'
        )
      )
    ).toMatch(/Cannot reach the server/);
  });
});
