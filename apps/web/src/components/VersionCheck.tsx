import { useState } from 'react';
import { useUpdateStore, versionLabel } from '../state/appUpdate';

const SAID = {
  ready: 'A new version is ready — press Reload in the bar at the bottom.',
  latest: 'This is the latest version.',
  offline: 'No connection — try again when the phone has signal.',
  unavailable: 'Checking works in the app as installed from the live site, not on this test copy.'
} as const;

/** "Version 30 Sep 2026, 13:05 · a1b2c3d" and "Check for a new version" (Account, the install page). */
export function VersionCheck() {
  const check = useUpdateStore((s) => s.check);
  const ready = useUpdateStore((s) => s.ready);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<keyof typeof SAID | null>(null);
  const go = async () => {
    setBusy(true);
    try { setSaid(await check()); } finally { setBusy(false); }
  };
  return (
    <div className="stack--sm" data-testid="version-check">
      <div className="muted-text">
        Version <span data-testid="app-version" style={{ color: 'var(--pf-ink)', fontWeight: 500 }}>{versionLabel()}</span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <button className="btn btn-secondary" disabled={busy} onClick={go} data-testid="check-update">
          {busy ? 'Checking…' : 'Check for a new version'}
        </button>
        {(said || ready) && (
          <span role="status" data-testid="check-update-said" className="muted-text">{SAID[ready ? 'ready' : said!]}</span>
        )}
      </div>
    </div>
  );
}
