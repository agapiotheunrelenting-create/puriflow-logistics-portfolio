import { useEffect, useState } from 'react';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { OwnPasswordForm } from '../components/OwnPasswordForm';
import { LogoutButton } from '../components/LogoutButton';
import { ROLE_NAME } from '../components/AccountMenu';
import { VersionCheck } from '../components/VersionCheck';
import { useLocation, useNavigate } from 'react-router-dom';
import { PushCard } from '../components/PushCard';
import { DataSaverSwitch, NewWorkSoundSwitch } from '../components/DataSaverSwitch';
import { getMyExpiry, type MyExpiry } from '../api/endpoints';


const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (d: string) => { const [y, m, dd] = d.split('-'); return `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}`; };
/** v143: how an expiry date reads — red once it has passed, amber in its last 30 days. Never a block. */
export function expiryState(day: string | null, today: string): { words: string; tone: 'bad' | 'warn' | 'ok' } | null {
  if (!day) return null;
  const left = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (left < 0) return { words: `Expired ${dayWords(day)}`, tone: 'bad' };
  if (left <= 30) return { words: `Expires ${dayWords(day)} · in ${left} day${left === 1 ? '' : 's'}`, tone: 'warn' };
  return { words: `Expires ${dayWords(day)}`, tone: 'ok' };
}
const TONE_COLOUR = { bad: 'var(--pf-red-ink)', warn: 'var(--pf-amber-ink)', ok: 'var(--pf-ink)' } as const;

/** My account: who is signed in, change my password, log out. Every role has it. */
export function AccountScreen() {
  const driver = useAuthStore((s) => s.driver);
  const vehicle = useAuthStore((s) => s.vehicleRegistration);
  useHeader('Account', driver?.name ?? 'Account');
  const [changed, setChanged] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  /* v143: my licence and PrDP, as the office keeps them. */
  const [expiry, setExpiry] = useState<MyExpiry | null>(null);
  useEffect(() => {
    if (driver?.role !== 'driver' && driver?.role !== 'technician') return;
    let on = true;
    getMyExpiry().then((e) => { if (on) setExpiry(e); }).catch(() => undefined);
    return () => { on = false; };
  }, [driver?.role]);
  const today = new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
  /* Account → Notifications opens this page at the notifications card. */
  useEffect(() => {
    if (location.hash !== '#notifications') return;
    const t = setTimeout(() => document.getElementById('notifications')?.scrollIntoView({ block: 'start' }), 60);
    return () => clearTimeout(t);
  }, [location.hash]);

  if (!driver) return null;
  return (
    <div className="screen stack" data-testid="account-screen">
      <div className="card stack--sm">
        <div className="kicker">Signed in</div>
        <div style={{ font: '600 17px/1.3 Inter', color: 'var(--pf-ink)' }}>{driver.name}</div>
        <div className="muted-text">
          {ROLE_NAME[driver.role] ?? driver.role}
          {driver.loginCode ? ` · login code ${driver.loginCode}` : ''}
          {vehicle ? ` · vehicle ${vehicle}` : ''}
        </div>
        {expiry && ([['Driver\'s licence', expiry.licence, 'licence'], ['PrDP', expiry.prdp, 'prdp']] as const).map(([label, day, id]) => {
          const st = expiryState(day, today);
          return st ? (
            <div key={id} data-testid={`account-${id}`} data-tone={st.tone} style={{ font: '500 13px/1.45 Inter', color: TONE_COLOUR[st.tone] }}>
              {label}: {st.words}
            </div>
          ) : null;
        })}
      </div>

      {/* v98: notifications on this phone, for the people the app sends them to. */}
      {(driver.role === 'driver' || driver.role === 'technician') && <PushCard id="notifications" />}

      <div className="card">
        {changed && (
          <div role="status" data-testid="password-changed" style={{ border: '1px solid var(--pf-border-strong)', background: 'var(--pf-inset)', borderRadius: 8, padding: '12px 14px', font: '500 13px/1.45 Inter', color: 'var(--pf-ink)', marginBottom: 16 }}>
            {changed}
          </div>
        )}
        <OwnPasswordForm
          key={round}
          loginCode={driver.loginCode}
          submitLabel="Change my password"
          onDone={() => {
            setChanged('Your password is changed. Use it the next time you sign in. Any other phone or computer signed in as you has been signed out; this one stays signed in.');
            setRound((n) => n + 1);
          }}
          intro={
            <div>
              <div className="kicker">Change my password</div>
            </div>
          }
        />
      </div>

      <div className="card stack--sm" data-testid="account-app">
        <div className="kicker">This app</div>
        <DataSaverSwitch />
        <NewWorkSoundSwitch />
        <VersionCheck />
        <div>
          <button className="btn btn-ghost" onClick={() => navigate('/install')} data-testid="account-install-link">
            Install the app, or send it to a driver's phone ›
          </button>
        </div>
      </div>

      <div className="card stack--sm">
        <div className="kicker">Log out</div>
        <div className="muted-text">
          Anything not sent yet is kept.
        </div>
        <LogoutButton variant="page" />
      </div>
    </div>
  );
}
