import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { androidDownloadLink, getAndroidBuild, type AndroidBuild } from '../api/endpoints';
import { API_BASE } from '../api/client';
import { useAuthStore } from '../state/authStore';
import { inAndroidApp, phoneState } from '../state/phoneSetup';

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg' });

/**
 * V10.1 A1 — the Android app (background GPS) on Install the app: the newest version Puriflow signed, to download on a
 * phone, or, inside the app, to update to when this phone has an older one. The download is a link that works for ten
 * minutes, opened by the phone's browser.
 */
export function AndroidAppCard() {
  const navigate = useNavigate();
  const signedIn = useAuthStore((s) => !!s.driver);
  const [build, setBuild] = useState<AndroidBuild | null | 'none'>(null);
  const [mine, setMine] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const app = inAndroidApp();

  useEffect(() => {
    if (!signedIn) return;
    void getAndroidBuild().then(setBuild).catch(() => setBuild('none'));
    if (app) void phoneState().then((s) => setMine(s?.versionCode ?? null));
  }, [signedIn, app]);

  if (signedIn && (build === null || build === 'none')) return null;

  const download = async () => {
    setBusy(true);
    setErr('');
    try {
      const { path } = await androidDownloadLink();
      window.location.href = `${API_BASE}${path}`;
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'The download could not start. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const b = build as AndroidBuild | null;
  const current = app && b && mine !== null && mine >= b.versionCode;
  return (
    <div className="card stack--sm" data-testid="install-android-app">
      <div className="kicker">Android app</div>
      {!signedIn ? (
        <div>
          <button className="btn btn-secondary" onClick={() => navigate('/login')} data-testid="android-app-signin">Sign in to download</button>
        </div>
      ) : current ? (
        <div className="install-state install-state--done" data-testid="android-app-current">This phone has the newest version ({b!.versionName})</div>
      ) : (
        <>
          <div style={{ font: '500 14px/1.4 Inter', color: 'var(--pf-ink)' }} data-testid="android-app-version">
            {app ? `Version ${b!.versionName} is ready` : `Puriflow Logistics ${b!.versionName}`} · {day(b!.uploadedAt)} · {mb(b!.size)}
          </div>
          <div>
            <button className="btn btn-primary" disabled={busy} onClick={() => void download()} data-testid="android-app-download">
              {busy ? 'Starting…' : app ? 'Update the app' : 'Download the Android app'}
            </button>
          </div>
          {/* Prevents the one mistake on a first install: refusing the phone's question about this browser. */}
          <div className="muted-text">Android asks to allow installs from the browser: allow it once.</div>
          {err && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }}>{err}</div>}
        </>
      )}
    </div>
  );
}
