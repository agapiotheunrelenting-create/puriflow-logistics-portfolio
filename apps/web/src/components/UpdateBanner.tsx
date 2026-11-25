import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useUpdateStore } from '../state/appUpdate';

/* A delivery or a job card half done: what is typed on it is held only on
   this screen, so the driver is told before choosing to reload. */
const IN_PROGRESS = /^\/(fulfil|sign|jobcard)\//;

/**
 * "A new version of Puriflow Logistics is ready." with Reload — the same
 * words and the same choice as Puriflow Ops (state/appUpdate.ts). On every
 * screen, the sign-in included; never forced. Above the bottom menu on a
 * phone, in the corner on a laptop; not printed.
 */
export function UpdateBanner() {
  const ready = useUpdateStore((s) => s.ready);
  const reload = useUpdateStore((s) => s.reload);
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);
  if (!ready) return null;
  const midJob = IN_PROGRESS.test(pathname);
  return (
    <div role="status" data-testid="update-ready" className="update-bar no-print">
      <div style={{ flex: '1 1 200px', minWidth: 0 }}>
        <div>A new version of Puriflow Logistics is ready.</div>
        {midJob && (
          <div data-testid="update-mid-job" className="update-bar__note">
            Finish this stop first — what is typed on this screen is not kept. Anything already sent or waiting to send is.
          </div>
        )}
      </div>
      <button
        className="btn update-bar__btn"
        data-testid="update-reload"
        disabled={busy}
        onClick={() => { setBusy(true); reload(); }}
      >
        {busy ? 'Reloading…' : 'Reload'}
      </button>
    </div>
  );
}
