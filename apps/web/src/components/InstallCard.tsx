import { useState } from 'react';
import { installOffer, useInstallStore } from '../state/install';

/**
 * "Install the app", on the home screens — only where it can be done and
 * only when it is not done already (see state/install.ts). `compact` is
 * the one-line version under the sign-in form.
 */
export function InstallCard({ compact = false }: { compact?: boolean }) {
  const deferred = useInstallStore((s) => s.deferred);
  const installed = useInstallStore((s) => s.installed);
  const snoozedUntil = useInstallStore((s) => s.snoozedUntil);
  const install = useInstallStore((s) => s.install);
  const snooze = useInstallStore((s) => s.snooze);
  const [steps, setSteps] = useState(false);
  const [busy, setBusy] = useState(false);

  const offer = installOffer({ deferred, installed, snoozedUntil });
  if (!offer) return null;

  const go = async () => {
    if (offer === 'ios') { setSteps((v) => !v); return; }
    setBusy(true);
    try { await install(); } finally { setBusy(false); }
  };

  const iosSteps = steps && (
    <ol data-testid="install-ios-steps" style={{ margin: '10px 0 0', paddingLeft: 20, font: '400 13px/1.6 Inter', color: 'var(--pf-ink-2)' }}>
      <li>Tap <strong>Share</strong> — the square with the arrow, at the bottom of Safari.</li>
      <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
      <li>Open Puriflow Logistics from its icon from now on.</li>
    </ol>
  );

  if (compact) {
    return (
      <div data-testid="install-compact" className="muted-text" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        <span>Use it as an app on this device:</span>
        <button className="btn btn-ghost" style={{ minHeight: 36 }} disabled={busy} onClick={go}>
          {offer === 'ios' ? 'How to install' : 'Install the app'}
        </button>
        {iosSteps && <div style={{ flexBasis: '100%' }}>{iosSteps}</div>}
      </div>
    );
  }

  return (
    <div className="card" data-testid="install-card" style={{ borderLeft: '3px solid var(--pf-brand)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="kicker">Install the app</div>
      <div style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)' }}>Puriflow Logistics on your home screen</div>
      {iosSteps}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" disabled={busy} onClick={go} data-testid="install-go">
          {offer === 'ios' ? (steps ? 'Hide the steps' : 'Show me how') : busy ? 'Installing…' : 'Install'}
        </button>
        <button className="btn btn-secondary" onClick={snooze} data-testid="install-later">Not now</button>
      </div>
    </div>
  );
}
