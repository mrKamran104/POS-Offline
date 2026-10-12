/** Shared client error helpers for API + UI. */

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const NETWORK_HINT =
  'Cannot reach the server. If this is an extra till, check that the main PC is on and the LAN address is correct. Otherwise start the app/backend and try again.';

export function isNetworkError(error: unknown): boolean {
  if (error instanceof ApiError) return error.status === 0 || error.code === 'NETWORK';
  if (!(error instanceof Error)) return false;
  const msg = error.message.toLowerCase();
  // Browsers surface failed fetch as TypeError("Failed to fetch") / similar —
  // do NOT treat every TypeError (e.g. "x is not a function") as offline.
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed') ||
    (error.name === 'TypeError' &&
      (msg.includes('fetch') || msg.includes('network') || msg.includes('load failed')))
  );
}

/** User-facing message from any thrown value. */
export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }
  if (isNetworkError(error)) {
    return NETWORK_HINT;
  }
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  if (typeof error === 'string' && error.trim()) {
    return error;
  }
  return fallback;
}

export function messageForHttpStatus(status: number, serverMessage?: string): string {
  if (serverMessage?.trim()) return serverMessage.trim();
  switch (status) {
    case 400:
      return 'Invalid request. Check the details and try again.';
    case 401:
      return 'Please sign in again.';
    case 403:
      return 'You do not have permission for this action.';
    case 404:
      return 'The requested item was not found.';
    case 409:
      return 'This conflicts with existing data.';
    case 422:
      return 'Some fields are invalid. Please review and try again.';
    case 429:
      return 'Too many requests. Please wait a moment and try again.';
    case 413:
      return 'File or request is too large. Try a smaller CSV.';
    case 500:
    case 502:
    case 503:
      return 'Server error. Please try again in a moment.';
    default:
      return status >= 500 ? 'Server error. Please try again.' : 'Request failed.';
  }
}
