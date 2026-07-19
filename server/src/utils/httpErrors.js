/** Safe client-facing error message (avoid leaking DB/internal details). */
export function publicErrorMessage(error, fallback = 'Request failed') {
  if (!error) return fallback;
  if (error.name === 'ZodError') return 'Invalid request';
  if (error.status && error.status < 500) {
    return error.message || fallback;
  }
  return fallback;
}

export function sendRouteError(res, error, fallback) {
  const status = error?.status || (error?.name === 'ZodError' ? 400 : 500);
  const payload = { error: publicErrorMessage(error, fallback) };
  if (error?.requiresRenewal) payload.requiresRenewal = true;
  if (status >= 500) {
    console.error('[api]', error?.message || error);
  }
  res.status(status).json(payload);
}
