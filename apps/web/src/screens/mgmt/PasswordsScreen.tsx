import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../../api/client';
import { openWorkerView, sessionState } from '../../api/endpoints';
import { useAuthStore } from '../../state/authStore';
import { isDesktop } from '../../state/device';
import { roleHomePath } from '../../components/ProtectedRoute';
import { addPasskey, passkeyKey, passkeysWork, passkeyWords } from '../../state/passkey';
import { useHeader } from '../../state/chromeStore';
import {
  addTeamLogin, editTeamLogin, getWorkerPasswords, resetWorkerPassword, unlockPasswords, myPasskeys, passkeyRemove, type Passkey, signedUndertakings, signedUndertaking, type SignedUndertaking,
  type TeamRole, type WorkerPassword, type TeamOwner, claimOwner, eraseLoginCheck, eraseLogin, approveLoginDevice, removeLoginDevice, type LoginDeviceRow
} from '../../api/endpoints';
import { deviceWords } from '../../state/device';

/* v99 (§11): the words for each kind of login. */
const ROLE_WORDS: Record<string, string> = { driver: 'Driver', technician: 'Technician', management: 'Management', coordinator: 'Warehouse coordinator', workshop: 'Workshop' };
/* A starting code for a new login, the shape the team already uses. */
const CODE_PREFIX: Record<TeamRole, string> = { driver: 'PDR', technician: 'PTECH', management: 'MGMT', coordinator: 'PWH', workshop: 'PWS' };
const cleanCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');
/* v140: a name for this device's passkey, so the list later says which one to remove. */

/**
 * Settings → Team logins (was Passwords).
 *
 * v99, the office's brief of 4 October: "add drivers, add technicians,
 * add managers, change usernames." A login is added here (it gets a
 * one-time password, shown once), renamed (the name, or the login code it
 * signs in with — the password stays), or switched off and on. Every one
 * of those asks for the authorisation code, checked on the server, and is
 * told to the office's Notifications.
 *
 * What this screen can and cannot do is set by how passwords are stored,
 * not by a design choice: only a bcrypt hash is kept, and a hash does not
 * reverse. Nothing — not this screen, not the database, not the server —
 * can read a worker's current password back out. That is the point of
 * hashing it.
 *
 * So the screen does the thing the office actually needs when a driver
 * rings up having forgotten theirs: it SETS a new one and shows it once,
 * at that moment. After the panel closes it is gone for good and the only
 * way back is another reset.
 *
 * Two gates, and the second is checked on the server. A prompt the client
 * could skip would be decoration.
 */
/* "29 Sept 2026", as the office writes it — not the browser's own (US) order. */
const saDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg' }) : '';

export function PasswordsScreen() {
  const [workers, setWorkers] = useState<WorkerPassword[]>([]);
  const [unlocked, setUnlocked] = useState(false);
  const [secondary, setSecondary] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /* The one moment the plaintext exists in the browser. Held in component
     state only — never written to storage, never re-fetchable. */
  const [issued, setIssued] = useState<{ name: string; loginCode: string; password: string; isNew?: boolean } | null>(null);
  /* v99: the add form, and the one card being edited. */
  const [adding, setAdding] = useState<{ name: string; role: TeamRole; loginCode: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; loginCode: string; branch: string } | null>(null);
  /* v113 (CHAT-01): the branches a login can belong to, from the server. */
  const [branches, setBranches] = useState<string[]>(['Dainfern', 'Ferndale']);
  const [done, setDone] = useState('');
  /* v140 (the owner, 19 October: "I am the only one permitted to change and edit passwords"): once the owner's login
     is marked, only it changes Team logins; the others see the list. */
  const [owner, setOwner] = useState<TeamOwner>({ marked: false, isMe: false });
  const [claiming, setClaiming] = useState(false);
  const [offerShut, setOfferShut] = useState(false);
  /* A password the owner looked at: shown for 30 seconds, never stored. */
  const [erasing, setErasing] = useState<{ id: string; name: string; code: string; retired: boolean } | null>(null);
  const mayChange = !owner.marked || owner.isMe;

  useHeader('Settings', 'Team logins');
  const navigate = useNavigate();
  /* Ops v192.11: signed in with a passkey, Team logins opens unlocked until sign-out or 12 hours. */
  useEffect(() => {
    sessionState().then((s) => { if (s.passkeyUntil) setUnlocked(true); }).catch(() => undefined);
  }, []);
  /* The passkey no longer covers it (12 hours passed): back to the unlock card. */
  const lapsed = (e: unknown) => {
    if (e instanceof ApiError && e.code === 'confirm_again') { setUnlocked(false); setSecondary(''); }
  };

  const reload = async () => {
    const r = await getWorkerPasswords();
    setWorkers(r.workers);
    if (r.owner) setOwner(r.owner);
    if (r.branches?.length) setBranches(r.branches);
  };
  useEffect(() => {
    void reload();
  }, []);

  /* One busy flag, one error line, one success line, for every action. */
  const act = async (fn: () => Promise<void>) => {
    setError('');
    setDone('');
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      lapsed(e);
      setError(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  const startAdd = (role: TeamRole = 'driver') => {
    setEditing(null);
    setIssued(null);
    setAdding({ name: '', role, loginCode: CODE_PREFIX[role] });
  };
  const add = () => act(async () => {
    if (!adding) return;
    const r = await addTeamLogin({ secondaryPassword: secondary, name: adding.name.trim(), role: adding.role, loginCode: cleanCode(adding.loginCode) });
    setIssued({ name: r.name, loginCode: r.loginCode, password: r.password, isNew: true });
    setAdding(null);
    await reload();
  });
  const saveEdit = (w: WorkerPassword) => act(async () => {
    if (!editing) return;
    const body: { secondaryPassword: string; name?: string; loginCode?: string; branch?: string | null } = { secondaryPassword: secondary };
    if (editing.name.trim() !== w.name) body.name = editing.name.trim();
    if (cleanCode(editing.loginCode) !== w.loginCode) body.loginCode = cleanCode(editing.loginCode);
    if ((editing.branch || null) !== (w.branch ?? null)) body.branch = editing.branch || null;
    const r = await editTeamLogin(w.id, body);
    setEditing(null);
    setDone(r.changed ? (body.loginCode ? `${r.name} now signs in with ${r.loginCode}, with the same password.` : `${r.name} saved.`) : 'Nothing changed.');
    await reload();
  });
  /* V91-DEV1 (the owner, 24 Nov): each device of a login on its own — approving one signs nobody out; removing one signs
     out that device only. */
  const approveDevice = (w: WorkerPassword, d: LoginDeviceRow) => act(async () => {
    await approveLoginDevice(w.id, d.id, secondary);
    setDone(`${w.name} can sign in on ${d.name || 'that device'} now. Their other devices stay signed in.`);
    await reload();
  });
  const removeDevice = (w: WorkerPassword, d: LoginDeviceRow) => act(async () => {
    await removeLoginDevice(w.id, d.id, secondary);
    setDone(`${d.name || 'That device'} is off ${w.name}'s login and signed out.`);
    await reload();
  });
  const setActive = (w: WorkerPassword, active: boolean) => act(async () => {
    await editTeamLogin(w.id, { secondaryPassword: secondary, active });
    setDone(active ? `${w.name} can sign in again.` : `${w.name} is switched off and signed out everywhere. Their work stays on the record.`);
    await reload();
  });

  /* Ops v192.11: a worker's view, on an office computer — read-only for an hour; their phone stays signed in. */
  const openView = (w: WorkerPassword) => act(async () => {
    const r = await openWorkerView(w.id, secondary || undefined);
    useAuthStore.getState().beginView({ accessToken: r.accessToken, refreshToken: r.refreshToken, driver: r.driver, by: r.view.by, until: r.view.until });
    navigate(roleHomePath(r.driver.role), { replace: true });
  });
  const viewable = (w: WorkerPassword) => w.active && ['driver', 'technician', 'coordinator', 'workshop'].includes(w.role);

  /* v136: this login's passkeys, and a passkey in place of the code. */
  const [keys, setKeys] = useState<{ site: string | null; passkeys: Passkey[] } | null>(null);
  const [keyName, setKeyName] = useState('');
  const loadKeys = () => myPasskeys().then(setKeys).catch(() => setKeys(null));
  useEffect(() => { void loadKeys(); }, []);
  const usePasskey = () => act(async () => {
    let key: string;
    try { key = await passkeyKey(); } catch (e) { throw new Error(passkeyWords(e)); }
    setSecondary(key);
    await unlockPasswords(key);
    setUnlocked(true);
  });
  const addThisDevice = (name = keyName.trim() || deviceWords()) => act(async () => {
    try { setKeys(await addPasskey(secondary, name).then((r) => ({ site: keys?.site ?? null, passkeys: r.passkeys }))); }
    catch (e) { throw new Error(passkeyWords(e)); }
    setKeyName('');
    setDone('Done. Next time, unlock with your fingerprint, face or PIN.');
  });
  const removeKey = (k: Passkey) => act(async () => {
    const r = await passkeyRemove(k.id, secondary);
    setKeys({ site: keys?.site ?? null, passkeys: r.passkeys });
  });
  const hasKeyHere = !!keys?.site && !!keys.passkeys.some((k) => k.site === keys.site);
  /* A passkey confirmed now where this device has one; the code typed at unlock where it has none. */
  const freshCode = async () => {
    if (!hasKeyHere || !passkeysWork()) return secondary;
    try { return await passkeyKey(); } catch (e) { throw new Error(passkeyWords(e)); }
  };

  const claim = () => act(async () => {
    const r = await claimOwner(secondary);
    setOwner(r.owner);
    setClaiming(false);
    setDone('Marked. From now on only this login changes Team logins.');
    await reload();
  });
  const askErase = (w: WorkerPassword) => act(async () => {
    const code = await freshCode();
    const r = await eraseLoginCheck(w.id, code);
    setErasing({ id: w.id, name: r.name, code, retired: !!r.erased['logins retired, their deliveries kept'] });
  });
  const doErase = () => act(async () => {
    if (!erasing) return;
    const r = await eraseLogin(erasing.id, erasing.code);
    setErasing(null);
    setDone(`${r.name} is deleted.`);
    await reload();
  });

  const unlock = async (code = secondary) => {
    setError('');
    setBusy(true);
    try {
      await unlockPasswords(code);
      setUnlocked(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not unlock.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async (w: WorkerPassword) => {
    setError('');
    setBusy(true);
    try {
      const r = await resetWorkerPassword(w.id, secondary);
      setIssued({ name: r.name, loginCode: r.loginCode, password: r.password });
      const fresh = await getWorkerPasswords();
      setWorkers(fresh.workers);
    } catch (e) {
      lapsed(e);
      setError(e instanceof Error ? e.message : 'Could not reset that password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen screen--wide stack">
      {!mayChange && (
        <div className="card" data-testid="owner-only" style={{ padding: '12px 14px', font: '500 13px Inter' }}>Only the owner changes Team logins.</div>
      )}

      {!unlocked && mayChange && (
        <div className="card stack--sm" style={{ padding: 16 }}>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Unlock Team logins</div>
          {/* v140: the passkey first, where this device has one. */}
          {hasKeyHere && passkeysWork() && (
            <button className="btn btn-primary" data-testid="passkey-fill" disabled={busy} onClick={usePasskey}>Use fingerprint or PIN</button>
          )}
          <input
            className="input input--lg"
            type="password"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            value={secondary}
            onChange={(e) => setSecondary(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && unlock()}
            placeholder="Authorisation code"
            aria-label="Authorisation code"
          />
          <button className={hasKeyHere && passkeysWork() ? 'btn btn-outline-brand' : 'btn btn-primary'} disabled={busy || !secondary} onClick={() => unlock()}>
            Unlock with the code
          </button>
        </div>
      )}

      {/* v140: offered at once after the code, no longer folded away. */}
      {unlocked && passkeysWork() && keys && !hasKeyHere && !offerShut && (
        <div className="card stack--sm" data-testid="passkey-offer" style={{ padding: 16, borderLeft: '3px solid var(--pf-brand)' }}>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Use your fingerprint next time?</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" data-testid="passkey-offer-yes" disabled={busy} onClick={() => addThisDevice()}>Use fingerprint or PIN</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => setOfferShut(true)}>Not now</button>
          </div>
        </div>
      )}

      {/* v140: the owner's login, marked once. */}
      {unlocked && !owner.marked && (
        <div className="card stack--sm" data-testid="owner-claim" style={{ padding: 16 }}>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Is this the owner's login?</div>
          {claiming ? (<>
            <div style={{ font: '500 13px/1.5 Inter', color: 'var(--pf-ink)' }}>Only this login will then add, change, reset and delete Team logins.</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-primary" data-testid="owner-claim-yes" disabled={busy} onClick={claim}>Yes, mark it as mine</button>
              <button className="btn btn-ghost" disabled={busy} onClick={() => setClaiming(false)}>Cancel</button>
            </div>
          </>) : (
            <div><button className="btn btn-outline-brand" data-testid="owner-claim-start" disabled={busy} onClick={() => setClaiming(true)}>This is my login</button></div>
          )}
        </div>
      )}
      {unlocked && passkeysWork() && keys && (
        <details className="card" data-testid="passkeys" style={{ padding: '12px 16px' }}>
          <summary style={{ font: '600 14px Inter', color: 'var(--pf-ink)', cursor: 'pointer' }}>Passkeys ({keys.passkeys.length})</summary>
          <div className="stack--sm" style={{ marginTop: 10 }}>
            {keys.passkeys.map((k) => (
              <div key={k.id} data-testid="passkey-row" className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ font: '600 14px Inter', flex: '1 1 160px' }}>{k.name}</span>
                <span className="muted-text">{k.site}</span>
                <button className="btn btn-ghost" disabled={busy} onClick={() => removeKey(k)}>Remove</button>
              </div>
            ))}
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <input className="input" style={{ flex: '1 1 180px' }} placeholder="This device's name" data-testid="passkey-name" maxLength={60}
                value={keyName} onChange={(e) => setKeyName(e.target.value)} />
              <button className="btn btn-primary" data-testid="passkey-add" disabled={busy} onClick={() => addThisDevice()}>Add this device</button>
            </div>
          </div>
        </details>
      )}

      {error && (
        <div className="card" style={{ borderLeft: '3px solid var(--pf-red-ink)', padding: '12px 14px', font: '500 13px Inter' }}>
          {error}
        </div>
      )}

      {done && (
        <div className="card" role="status" data-testid="team-done" style={{ borderLeft: '3px solid var(--pf-brand)', padding: '12px 14px', font: '500 13px Inter' }}>
          {done}
        </div>
      )}

      {unlocked && !adding && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" data-testid="add-driver" disabled={busy} onClick={() => startAdd('driver')}>Add a driver</button>
          <button className="btn btn-outline-brand" data-testid="add-technician" disabled={busy} onClick={() => startAdd('technician')}>Add a technician</button>
          <button className="btn btn-outline-brand" data-testid="add-management" disabled={busy} onClick={() => startAdd('management')}>Add a manager</button>
        </div>
      )}

      {unlocked && adding && (
        <div className="card stack--sm" data-testid="add-login" style={{ padding: 16 }}>
          <div style={{ font: '600 15px Inter', color: 'var(--pf-ink)' }}>Add a {ROLE_WORDS[adding.role].toLowerCase()} login</div>
          <label className="field">
            <span className="kicker">Their name</span>
            <input className="input" data-testid="add-name" value={adding.name} maxLength={80} placeholder="e.g. Sipho"
              onChange={(e) => setAdding({ ...adding, name: e.target.value })} />
          </label>
          <label className="field">
            <span className="kicker">Kind of login</span>
            <select className="input" data-testid="add-role" value={adding.role}
              onChange={(e) => {
                const role = e.target.value as TeamRole;
                /* The code follows the kind until someone types their own. */
                const typed = adding.loginCode !== CODE_PREFIX[adding.role];
                setAdding({ ...adding, role, loginCode: typed ? adding.loginCode : CODE_PREFIX[role] });
              }}>
              <option value="driver">Driver — the round and deliveries</option>
              <option value="technician">Technician — filter services and installations</option>
              <option value="coordinator">Warehouse coordinator — counts the Warehouse for Puriflow Inventory</option>
              <option value="workshop">Workshop — dispenser repairs</option>
              <option value="management">Management — this side of the app</option>
            </select>
          </label>
          <label className="field">
            <span className="kicker">Login code</span>
            <input className="input" data-testid="add-code" value={adding.loginCode} maxLength={20} autoCapitalize="characters" spellCheck={false}
              onChange={(e) => setAdding({ ...adding, loginCode: cleanCode(e.target.value) })} />
            <span className="muted-text">3 to 20 letters and digits, like {CODE_PREFIX[adding.role]}1800.</span>
          </label>
          <div className="muted-text">
            A one-time password is shown once, here.
            {adding.role === 'coordinator' && ' Their count goes to Puriflow Inventory\'s Stock count for the Warehouse; nothing to add in the office.'}
            {adding.role !== 'management' && adding.role !== 'coordinator' && adding.role !== 'workshop' && ' For the office to send them work, add the same name (and code) to the office\'s driver or technician list.'}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" data-testid="add-save" disabled={busy || !adding.name.trim() || cleanCode(adding.loginCode).length < 3} onClick={add}>
              {busy ? 'Adding…' : 'Add login'}
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </div>
      )}

      {issued && (
        <div className="card stack--sm" data-testid="issued" style={{ borderLeft: '3px solid var(--pf-brand)', padding: 16 }}>
          <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>
            {issued.isNew ? `${issued.name} can sign in now with ${issued.loginCode}` : `New password for ${issued.name} (${issued.loginCode})`}
          </div>
          <div
            style={{
              font: '700 24px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace',
              letterSpacing: '.06em',
              background: 'var(--pf-inset)',
              border: '1px solid var(--pf-border-strong)',
              borderRadius: 8,
              padding: '14px 16px',
              userSelect: 'all'
            }}
          >
            {issued.password}
          </div>
          <div className="muted-text">
            {issued.isNew
              ? 'Shown once. It cannot be retrieved again — give it to them now, or reset it afresh. When they sign in with it, they are asked to choose their own.'
              : 'Shown once. It cannot be retrieved again — give it to the worker now, or reset it afresh. Every other session on that account has been signed out. When they sign in with it, they are asked to choose their own.'}
          </div>
          <button className="btn btn-secondary" onClick={() => setIssued(null)}>
            Done — hide it
          </button>
        </div>
      )}

      <div className="grid-fill">
        {workers.map((w) => (
          <div key={w.id} className="card stack--sm" style={{ padding: 15 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
              <div>
                <div style={{ font: '600 16px/1.3 Inter', color: 'var(--pf-ink)' }}>{w.name}</div>
                <div style={{ font: '500 11px Inter', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--pf-muted)', marginTop: 3 }}>
                  {w.loginCode} · {ROLE_WORDS[w.role] ?? w.role}
                </div>
              </div>
              {w.isOwner && <span className="muted-text" data-testid="owner-mark" style={{ color: 'var(--pf-brand)', fontWeight: 600 }}>Owner</span>}
              {!w.active && <span className="muted-text">inactive</span>}
            </div>

            <div
              style={{
                font: '600 18px ui-monospace, SFMono-Regular, Menlo, monospace',
                letterSpacing: '.3em',
                color: 'var(--pf-muted)'
              }}
            >
              {w.masked}
            </div>
            {erasing?.id === w.id && (
              <div className="stack--sm" data-testid="erase-confirm" style={{ borderLeft: '3px solid var(--pf-red-ink)', padding: '10px 12px' }}>
                <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Delete {erasing.name} permanently?</div>
                <div style={{ font: '500 13px/1.5 Inter', color: 'var(--pf-ink)' }}>
                  It cannot be undone.{erasing.retired ? ' Their signed delivery notes and job cards stay, with the name as signed.' : ''}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn btn-danger-outline" data-testid="erase-go" disabled={busy} onClick={doErase}>{busy ? 'Deleting…' : 'Delete permanently'}</button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => setErasing(null)}>Cancel</button>
                </div>
              </div>
            )}

            {(w.role === 'driver' || w.role === 'technician') && (
              <div className="muted-text" data-testid="login-push" data-on={w.phones ? 'true' : 'false'}
                style={w.phones ? undefined : { color: 'var(--pf-red-ink)', fontWeight: 600 }}>
                {w.phones ? `Notifications on${w.phones > 1 ? ` · ${w.phones} phones` : ''}` : 'Notifications off'}
              </div>
            )}
            {(w.role === 'driver' || w.role === 'technician') && (
              <div data-testid="login-device" data-held={(w.devices ?? []).some((d) => d.approved) ? 'true' : 'false'} style={{ display: 'grid', gap: 6 }}>
                {!(w.devices ?? []).length && <div className="muted-text">Not on a device yet</div>}
                {(w.devices ?? []).map((d) => (
                  <div key={d.id} data-testid="login-device-row" data-approved={d.approved ? 'true' : 'false'}
                    style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', ...(d.approved ? {} : { color: 'var(--pf-amber-ink)', fontWeight: 600 }) }}>
                    <span className={d.approved ? 'muted-text' : undefined}>
                      {d.approved ? `${d.name || 'A device'} · since ${saDate(d.since)} · last signed in ${saDate(d.lastSeen)}` : `${d.name || 'A new device'} · waiting since ${saDate(d.since)}`}
                    </span>
                    {unlocked && mayChange && !d.approved && (
                      <button className="btn btn-primary" style={{ width: 'auto', minHeight: 36 }} data-testid={`approve-device-${w.loginCode}`} disabled={busy} onClick={() => approveDevice(w, d)}>Approve</button>
                    )}
                    {unlocked && mayChange && (
                      <button className="btn btn-ghost" style={{ width: 'auto', minHeight: 36 }} data-testid={`remove-device-${w.loginCode}`} disabled={busy} onClick={() => removeDevice(w, d)}>Remove</button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {w.role !== 'management' && (
              <div className="muted-text" data-testid="login-branch">Team chat: All{w.branch ? ` and ${w.branch}` : ' (no home branch yet)'}</div>
            )}
            {unlocked && viewable(w) && isDesktop() && (
              <div>
                <button className="btn btn-outline-brand" data-testid={`view-${w.loginCode}`} disabled={busy} onClick={() => openView(w)}>Open their view</button>
              </div>
            )}
            <div className="muted-text" data-testid="password-status">
              {w.choseOwn
                ? `Chosen by ${w.name.split(' ')[0]} on ${saDate(w.passwordChangedAt)}`
                : w.keptAt
                ? `${w.name.split(' ')[0]} kept the password they were given on ${saDate(w.keptAt)}${w.setBy ? ` (set by ${w.setBy})` : ''} — whoever set it knows it`
                : w.passwordChangedAt
                ? `Set ${saDate(w.passwordChangedAt)}${w.setBy ? ` by ${w.setBy}` : ' from Render'} — they choose their own at their next sign-in`
                : 'Still the password it was set up with — they choose their own at their next sign-in'}
            </div>

            {editing?.id === w.id ? (
              <div className="stack--sm" data-testid="edit-login">
                <label className="field">
                  <span className="kicker">Name</span>
                  <input className="input" data-testid="edit-name" value={editing.name} maxLength={80}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                </label>
                <label className="field">
                  <span className="kicker">Login code</span>
                  <input className="input" data-testid="edit-code" value={editing.loginCode} maxLength={20} autoCapitalize="characters" spellCheck={false}
                    onChange={(e) => setEditing({ ...editing, loginCode: cleanCode(e.target.value) })} />
                </label>
                {/* v113 (CHAT-01): which branch's team chat they are in, besides All. */}
                {w.role !== 'management' && (
                  <label className="field">
                    <span className="kicker">Home branch</span>
                    <select className="input" data-testid="edit-branch" value={editing.branch} onChange={(e) => setEditing({ ...editing, branch: e.target.value })}>
                      <option value="">None yet — All only</option>
                      {branches.map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </label>
                )}
                {cleanCode(editing.loginCode) !== w.loginCode && (
                  <div className="muted-text" data-testid="code-warning">
                    From now on {w.name.split(' ')[0]} signs in with {cleanCode(editing.loginCode) || '…'}, with the same password.
                    If the office's driver or technician list names {w.loginCode}, change it there too.
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="btn btn-primary" data-testid="edit-save" disabled={busy || !editing.name.trim() || cleanCode(editing.loginCode).length < 3}
                    onClick={() => saveEdit(w)}>{busy ? 'Saving…' : 'Save'}</button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {mayChange && (
                  <button className="btn btn-outline-brand" disabled={!unlocked || busy || !w.active} onClick={() => reset(w)}>
                    {unlocked ? 'Set a new password' : 'Locked'}
                  </button>
                )}
                {unlocked && (
                  <button className="btn btn-ghost" data-testid={`rename-${w.loginCode}`} disabled={busy}
                    onClick={() => { setAdding(null); setEditing({ id: w.id, name: w.name, loginCode: w.loginCode, branch: w.branch ?? '' }); }}>
                    Rename or set branch
                  </button>
                )}
                {unlocked && (w.active ? (
                  <button className="btn btn-danger-outline" data-testid={`off-${w.loginCode}`} disabled={busy} onClick={() => setActive(w, false)}>
                    Switch off
                  </button>
                ) : (
                  <button className="btn btn-ghost" data-testid={`on-${w.loginCode}`} disabled={busy} onClick={() => setActive(w, true)}>
                    Switch back on
                  </button>
                ))}
                {unlocked && owner.isMe && !w.active && !w.isOwner && erasing?.id !== w.id && (
                  <button className="btn btn-danger-outline" data-testid={`erase-${w.loginCode}`} disabled={busy} onClick={() => askErase(w)}>
                    Delete permanently
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      {/* v136: the confidentiality undertakings, as signed. */}
      <Undertakings />
    </div>
  );
}

function Undertakings() {
  const [data, setData] = useState<Awaited<ReturnType<typeof signedUndertakings>> | null>(null);
  const [open, setOpen] = useState<(SignedUndertaking & { signature: string; words: string }) | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { signedUndertakings().then(setData).catch((e) => setErr(e instanceof Error ? e.message : 'Could not load them.')); }, []);
  if (err) return <div className="muted-text">{err}</div>;
  if (!data) return null;
  return (
    <details className="card" data-testid="undertakings" style={{ padding: '12px 16px' }}>
      <summary style={{ font: '600 14px Inter', color: 'var(--pf-ink)', cursor: 'pointer' }}>Confidentiality undertakings ({data.signed.length})</summary>
      <div className="stack--sm" style={{ marginTop: 10 }}>
        {data.waiting.length > 0 && <div className="muted-text" data-testid="undertakings-waiting" style={{ color: 'var(--pf-amber-ink)' }}>
          Not signed version {data.version} yet: {data.waiting.map((w) => w.name).join(', ')}</div>}
        {data.signed.map((x) => (
          <div key={x.id} className="row" data-testid="undertaking-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ font: '600 14px Inter', flex: '1 1 160px' }}>{x.fullName}</span>
            <span className="muted-text">{x.loginCode} · v{x.version} · {new Date(x.signedAt).toLocaleDateString('en-ZA')}</span>
            <button className="btn btn-ghost" onClick={() => signedUndertaking(x.id).then((r) => setOpen(r.undertaking)).catch(() => undefined)}>Open</button>
          </div>
        ))}
        {open && (
          <div className="card stack--sm" data-testid="undertaking-open" style={{ padding: 14 }}>
            {open.words.split('\n\n').map((w, i) => (i === 0 ? <strong key={i}>{w}</strong> : <p key={i} style={{ margin: 0, font: '400 13.5px/1.55 Inter' }}>{w}</p>))}
            <div className="muted-text">Signed {new Date(open.signedAt).toLocaleString('en-ZA')}</div>
            <img src={open.signature} alt={`${open.fullName}'s signature`} style={{ maxWidth: 320, background: '#FFFFFF', border: '1px solid var(--pf-border)', borderRadius: 8 }} />
            <button className="btn btn-ghost" onClick={() => setOpen(null)}>Close</button>
          </div>
        )}
      </div>
    </details>
  );
}
