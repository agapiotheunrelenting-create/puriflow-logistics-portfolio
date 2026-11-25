import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { installDevice, runningAsApp, useInstallStore } from '../state/install';
import { useAuthStore } from '../state/authStore';
import { roleHomePath } from '../components/ProtectedRoute';
import { ThemeToggle } from '../components/ThemeToggle';
import { QrCode } from '../components/QrCode';
import { VersionCheck } from '../components/VersionCheck';
import { AndroidAppCard } from '../components/AndroidAppCard';
import { inAndroidApp } from '../state/phoneSetup';

/**
 * Install the app — always reachable (v88): from the account menu, under
 * the sign-in, and at /install on its own, signed in or not.
 *
 * The home-screen card (components/InstallCard.tsx) appears only when the
 * browser offers its install and the app is not installed yet, and "Not
 * now" puts it away for a week — so the office had no way back to it.
 * This page always answers, for this device:
 *   · installed and open as the app, or installed already: said so;
 *   · the browser offers its install: one tap;
 *   · otherwise the steps for this phone or computer, by hand;
 * and, for a driver's phone, the link as a QR code to scan with the
 * phone's camera, to send on WhatsApp, or to copy. The same link opens
 * this page there, with the steps for that phone.
 */
export function InstallScreen() {
  const navigate = useNavigate();
  const driver = useAuthStore((s) => s.driver);
  const deferred = useInstallStore((s) => s.deferred);
  const installed = useInstallStore((s) => s.installed);
  const install = useInstallStore((s) => s.install);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const link = `${window.location.origin}/install`;
  const message = `Puriflow Logistics, the driver app. Open this link on your phone and install it: ${link}`;
  const asApp = runningAsApp();
  const device = installDevice();
  const canShare = typeof navigator.share === 'function';

  const back = () => navigate(driver ? roleHomePath(driver.role) : '/login');
  const go = async () => {
    setBusy(true);
    try { await install(); } finally { setBusy(false); }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      /* No clipboard (an older browser, or not allowed): the link is selectable on the page. */
      const el = document.getElementById('install-link');
      if (el) window.getSelection()?.selectAllChildren(el);
    }
  };

  const steps = (items: React.ReactNode[]) => (
    <ol data-testid="install-steps" style={{ margin: 0, paddingLeft: 20, font: '400 14px/1.65 Inter', color: 'var(--pf-ink-2)' }}>
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </ol>
  );

  let here: React.ReactNode;
  let hereState: string;
  if (asApp) {
    hereState = 'app';
    here = (
      <>
        <div className="install-state install-state--done">You are using the installed app</div>
        <div className="muted-text">Installed. New versions arrive by themselves.</div>
      </>
    );
  } else if (installed) {
    hereState = 'installed';
    here = (
      <>
        <div className="install-state install-state--done">Already installed on this device</div>
        <div className="muted-text">Open Puriflow Logistics from its icon on the home screen or in the app list, rather than in the browser.</div>
      </>
    );
  } else if (deferred) {
    hereState = 'prompt';
    here = (
      <>
        <div className="install-state">One tap installs it</div>
        <div>
          <button className="btn btn-primary" disabled={busy} onClick={go} data-testid="install-now">
            {busy ? 'Installing…' : 'Install the app'}
          </button>
        </div>
      </>
    );
  } else if (device === 'ios-safari') {
    hereState = 'ios-safari';
    here = (
      <>
        <div className="install-state">Two steps in Safari</div>
        {steps([
          <>Tap <strong>Share</strong> — the square with the arrow, at the bottom of Safari.</>,
          <>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</>,
          <>Open Puriflow Logistics from its icon from now on.</>
        ])}
      </>
    );
  } else if (device === 'ios-other') {
    hereState = 'ios-other';
    here = (
      <>
        <div className="install-state">Open this page in Safari</div>
        {steps([
          <>Copy the link below and open it in <strong>Safari</strong>.</>,
          <>Tap <strong>Share</strong> — the square with the arrow — then <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</>,
          <>Open Puriflow Logistics from its icon from now on.</>
        ])}
      </>
    );
  } else if (device === 'android') {
    hereState = 'android';
    here = (
      <>
        <div className="install-state">From Chrome's menu</div>
        {steps([
          <>In <strong>Chrome</strong>, tap the menu <strong>⋮</strong> at the top right.</>,
          <>Choose <strong>Install app</strong> (on some phones, <strong>Add to Home screen</strong>), then <strong>Install</strong>.</>,
          <>Another browser? Open this page in Chrome.</>
        ])}
        {/* v135 (the owner's pre-launch brief, §27–29): a Vodacom Smart Tab 8 — Android Go, 2 GB —
            showed no install. Chrome there may offer only Add to Home screen, and that is the install. */}
        <div className="muted-text" data-testid="install-android-more">
          Not in the menu? Update <strong>Chrome</strong> in the Play Store and open this page again. On a tablet with
          Android Go, Chrome may offer only <strong>Add to Home screen</strong>: that is the install there.
          {' '}<strong>Install unknown apps</strong> is not needed for this: only for the Android app's own file.
        </div>
      </>
    );
  } else {
    hereState = 'desktop';
    here = (
      <>
        <div className="install-state">From Chrome or Edge</div>
        {steps([
          <>Click the <strong>install</strong> icon at the right-hand end of the address bar — or open the browser's menu and choose <strong>Install</strong>.</>,
          <>Confirm with <strong>Install</strong>. It opens in its own window, and from the Start menu or the Dock.</>,
          <>Another browser? Open this page in Chrome or Edge.</>
        ])}
      </>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--pf-bg)' }} data-testid="install-screen">
      <div className="install-top no-print">
        <button className="btn btn-ghost" onClick={back} data-testid="install-back">‹ {driver ? 'Back' : 'Sign in'}</button>
        <div style={{ flex: 1 }} />
        <ThemeToggle variant="plain" />
      </div>
      <div className="screen stack" style={{ maxWidth: 760, margin: '0 auto' }}>
        <div>
          <div className="kicker">Puriflow Logistics</div>
          <h1 style={{ margin: '6px 0 0', font: '600 24px/1.25 Inter', color: 'var(--pf-brand)' }}>Install the app</h1>
        </div>

        {/* V10.1 A1: on an Android phone or tablet, the Android app (background GPS) first. */}
        {(device === 'android' || inAndroidApp()) && <AndroidAppCard />}

        <div className="card stack--sm" data-testid="install-this-device" data-state={hereState}>
          <div className="kicker">On this device</div>
          {here}
        </div>

        <div className="card" data-testid="install-share">
          <div className="kicker">On a driver's phone</div>
          <div className="install-share">
            <div style={{ flexShrink: 0 }}>
              <QrCode text={link} label={`QR code for ${link}`} />
            </div>
            <div className="stack--sm" style={{ flex: '1 1 240px', minWidth: 0 }}>
              <div className="muted-text">
                Point the phone's camera at the code, or send the link.
              </div>
              <div id="install-link" data-testid="install-link" className="install-link">{link}</div>
              <div className="install-actions">
                <a className="btn btn-primary install-btn-link" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" data-testid="install-whatsapp">
                  Send on WhatsApp
                </a>
                {canShare && (
                  <button className="btn btn-secondary" onClick={() => navigator.share({ title: 'Puriflow Logistics', text: message }).catch(() => undefined)}>
                    Share…
                  </button>
                )}
                <button className="btn btn-secondary" onClick={copy} data-testid="install-copy">{copied ? 'Copied' : 'Copy the link'}</button>
              </div>
            </div>
          </div>
        </div>

        <div className="card stack--sm">
          <div className="kicker">This version</div>
          <VersionCheck />
        </div>
      </div>
    </div>
  );
}
