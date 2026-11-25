import { useAuthStore } from '../state/authStore';
import { deviceKey, keyArrived, takeIssuedKey, useDeviceLock } from '../state/deviceLock';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export class ApiError extends Error {
  status: number;
  /** The server's word for the refusal, where it gives one (v132: 'handled_by'). */
  code?: string;
  /** What the server sent with the refusal, where it sends something (a stale save: the office's copy). */
  detail?: unknown;
  constructor(status: number, message: string, code?: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/* One refresh at a time: calls refused together for an expired token share it (with the lock on, the refresh is
   where a session from before the lock registers its device, once). */
let refreshing: Promise<string | null> | null = null;
function refreshAccessToken(): Promise<string | null> {
  refreshing ??= refreshOnce().finally(() => { refreshing = null; });
  return refreshing;
}

async function refreshOnce(again = false): Promise<string | null> {
  const { refreshToken, accessToken, setAccessToken, clear } = useAuthStore.getState();
  if (!refreshToken) return null;
  const key = deviceKey();
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Device-Key': key || 'none' },
    body: JSON.stringify({ refreshToken, expiredAccessToken: accessToken ?? undefined })
  });
  takeIssuedKey(res);
  if (!res.ok) {
    /* Only registered devices: this device is not on the list and the lock is on: the page, not the sign-in. */
    if (res.status === 403 && (await res.clone().json().catch(() => null))?.code === 'device_not_registered') {
      if (!again && await keyArrived(key)) return refreshOnce(true);
      useDeviceLock.getState().refuse();
      return null;
    }
    /* Ops v192.11: a worker's view that has run its hour goes back to the manager's own session, not to the sign-in. */
    if (useAuthStore.getState().viewing) useAuthStore.getState().endView();
    else clear();
    return null;
  }
  const data = (await res.json()) as { accessToken: string };
  // Access-token claims (vehicleVerified/registration) are carried forward server-side from
  // expiredAccessToken, so the client doesn't need to know or re-send them here.
  setAccessToken(data.accessToken);
  return data.accessToken;
}

/** CO-5 Stage C round 4 (E): `timeoutMs` gives each attempt its own wait (the one after a sign-in refresh starts afresh). */
export async function apiFetch<T>(path: string, options: RequestInit & { timeoutMs?: number } = {}, _retried = false): Promise<T> {
  const { accessToken, viewing } = useAuthStore.getState();
  /* Ops v192.11: a worker's view only reads. The server refuses any change from it too (auth/middleware.ts); here
     nothing is even sent, so no screen can act as the worker. Closing the view (its logout) is the one exception. */
  const method = (options.method ?? 'GET').toUpperCase();
  if (viewing && method !== 'GET' && method !== 'HEAD' && path !== '/auth/logout') {
    throw new ApiError(403, `This is ${viewing.name}'s view: nothing can be changed here.`, 'view_only');
  }
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  /* Only registered devices: this device's key with every call ("none" until it has one, so the server knows this app
     keeps the key it hands over); a new one kept when the server hands it over. */
  const sentKey = deviceKey();
  headers.set('X-Device-Key', sentKey || 'none');

  const { timeoutMs, ...init } = options;
  const signal = timeoutMs && typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(timeoutMs) : init.signal;
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, ...(signal ? { signal } : {}) });
  takeIssuedKey(res);

  if (res.status === 401 && !_retried && useAuthStore.getState().refreshToken) {
    const newToken = await refreshAccessToken();
    if (newToken) return apiFetch<T>(path, options, true);
  }

  if (!res.ok) {
    let message = res.statusText;
    let code: string | undefined;
    let detail: unknown;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
      if (typeof body?.code === 'string') code = body.code;
      /* This device is not on the list and the lock is on (or it was removed): the page replaces the app — unless its key
         was on its way in another answer, then the call is made again with it. */
      if (res.status === 403 && code === 'device_not_registered') {
        if (!_retried && await keyArrived(sentKey)) return apiFetch<T>(path, options, true);
        useDeviceLock.getState().refuse();
      }
      if (body?.detail !== undefined) detail = body.detail;
    } catch {
      // no JSON body
    }
    throw new ApiError(res.status, message, code, detail);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
