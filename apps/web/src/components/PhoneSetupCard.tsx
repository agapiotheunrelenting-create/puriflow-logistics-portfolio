import { useCallback, useEffect, useState } from 'react';
import { phoneReady, phoneSetup, phoneState, type PhoneState } from '../state/phoneSetup';

type Item = 'location' | 'battery' | 'notifications';

/**
 * V10.1 A1 — "Set up this phone", on the driver's and the technician's home, in the Android app only, until the phone
 * allows what the van's position needs with the screen off: location all the time, battery unrestricted, notifications
 * (the on-duty notice). Each row is one tap on the phone's own question; a row the phone will not ask again offers its
 * settings instead. Read again whenever the app comes back to the front (from those settings).
 */
export function PhoneSetupCard() {
  const [state, setState] = useState<PhoneState | null>(null);
  /* A row the phone did not change when asked (refused for good, or the battery question answered No): its settings next. */
  const [stuck, setStuck] = useState<Record<Item, boolean>>({ location: false, battery: false, notifications: false });
  const [busy, setBusy] = useState<Item | null>(null);

  const read = useCallback(() => { void phoneState().then(setState); }, []);
  useEffect(() => {
    read();
    const onShow = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', read);
    return () => { document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', read); };
  }, [read]);

  if (!state || phoneReady(state)) return null;

  const done: Record<Item, boolean> = { location: state.locationAlways, battery: state.battery, notifications: state.notifications };
  const ask = async (item: Item) => {
    setBusy(item);
    try {
      if (stuck[item]) { setState(await phoneSetup.openSettings()); return; }
      const before = state;
      const next = item === 'location' ? await phoneSetup.askLocation() : item === 'battery' ? await phoneSetup.askBattery() : await phoneSetup.askNotifications();
      setState(next);
      /* Location is two of the phone's questions (while using the app, then all the time): a step forward is not stuck.
         The battery question is answered after the app is back, so a No there leaves the row for its settings. */
      const moved = item === 'location' ? next.location !== before.location || next.locationAlways !== before.locationAlways : next[item] !== before[item];
      if (!moved) setStuck((a) => ({ ...a, [item]: true }));
    } catch {
      read();
    } finally {
      setBusy(null);
    }
  };

  const samsung = /samsung/i.test(state.maker);
  const rows: { item: Item; label: string; line?: string }[] = [
    { item: 'location', label: 'Location: all the time', line: state.location ? 'Choose “Allow all the time”.' : undefined },
    { item: 'battery', label: 'Battery: unrestricted', line: samsung ? 'Samsung: also keep it out of Sleeping apps (Battery → Background usage limits).' : undefined },
    { item: 'notifications', label: 'Notifications' }
  ];

  return (
    <div className="card" data-testid="phone-setup">
      <div style={{ font: '600 16px/1.3 Inter', color: 'var(--pf-brand)', marginBottom: 4 }}>Set up this phone</div>
      {rows.map(({ item, label, line }) => (
        <div key={item} data-testid={`phone-setup-${item}`} data-done={done[item] ? 'true' : 'false'}
          style={{ padding: '10px 0', borderTop: '1px solid var(--pf-hairline)' }}>
          <div className="row row--between" style={{ alignItems: 'center', gap: 12, flexWrap: 'nowrap' }}>
            <span style={{ font: '500 14px/1.35 Inter', color: 'var(--pf-ink)', minWidth: 0 }}>{label}</span>
            {done[item]
              ? <span className="chip chip--completed" style={{ flexShrink: 0 }}>Done</span>
              : (
                <button className="btn btn-outline-action" style={{ flexShrink: 0 }} disabled={busy !== null} onClick={() => void ask(item)} data-testid={`phone-setup-${item}-go`}>
                  {stuck[item] ? 'Open settings' : 'Allow'}
                </button>
              )}
          </div>
          {!done[item] && line && <div className="muted-text" style={{ marginTop: 4 }}>{line}</div>}
        </div>
      ))}
    </div>
  );
}
