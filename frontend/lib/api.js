export class ApiError extends Error { constructor(status, body) { super(body?.error?.message || `Request failed (${status})`); this.status = status; this.code = body?.error?.code || 'UNKNOWN'; } }

/** Thin fetch wrapper: JSON in/out, structured errors, and one place that handles expired sessions. */
export async function api(path, { method = 'GET', body, redirectOn401 = true } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new ApiError(0, { error: { code: 'NETWORK', message: 'Cannot reach the server. Check your connection and try again.' } }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && redirectOn401 && typeof window !== 'undefined' && !location.pathname.startsWith('/login')) {
      location.href = `/login?reason=${data?.error?.code === 'SESSION_EXPIRED' ? 'expired' : 'signin'}`;
    }
    throw new ApiError(res.status, data);
  }
  return data;
}
