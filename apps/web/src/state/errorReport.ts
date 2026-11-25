/* A crash on the phone, passed to the server and on to Sentry (Ops v104;
   the office, 5 October: "set up sentry for drivers app"). The server
   decides whether alerts are on (SENTRY_DSN there); with them off it
   answers and sends nothing on.

   What goes: the error's wording and stack, the screen's address (no
   query) and the build — never what was on the screen.

   What does not: a phone with no signal is normal for a driver, so a
   failed fetch, an offline phone, a refusal the server already explained
   (4xx), and the browser's own noise are not crashes. Five a session at
   most, each fault once. */
import { COMMIT } from './appUpdate';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';
const MAX_PER_SESSION = 5;
const NOISE = /Failed to fetch|NetworkError|Load failed|network error|ResizeObserver loop|AbortError|The user aborted|^Script error\.?$/i;
const seen = new Set<string>();
let sent = 0;

/** What would be sent, or null when it is not worth sending. Exported for the tests. */
export function errorReportOf(kind: 'error' | 'unhandledrejection', raw: unknown) {
  const e = raw instanceof Error ? raw : new Error(typeof raw === 'string' ? raw : (raw as { message?: string })?.message ?? 'Unknown error');
  const status = (raw as { status?: number })?.status;
  if (typeof status === 'number' && status < 500) return null;
  const message = `${e.name}: ${e.message}`.slice(0, 500);
  if (!e.message || NOISE.test(e.message) || e.name === 'AbortError') return null;
  return {
    kind,
    message,
    stack: (e.stack ?? '').slice(0, 4000) || undefined,
    where: location.pathname.slice(0, 200),
    build: (COMMIT || 'dev').slice(0, 40)
  };
}

function send(kind: 'error' | 'unhandledrejection', raw: unknown) {
  try {
    if (sent >= MAX_PER_SESSION || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
    const report = errorReportOf(kind, raw);
    if (!report || seen.has(report.message)) return;
    seen.add(report.message);
    sent++;
    void fetch(`${API_BASE}/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(report),
      keepalive: true
    }).catch(() => {});
  } catch {
    /* Reporting a crash must never be one. */
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (ev) => send('error', ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => send('unhandledrejection', ev.reason));
}
