import { useAppStore } from '../state/appStore';

/**
 * Data saver (v105): Off | On, on Account → This app. What it changes is in
 * state/dataSaver.ts; the words here say it plainly for the driver.
 */
export function DataSaverSwitch() {
  const on = useAppStore((s) => s.dataSaver);
  const setDataSaver = useAppStore((s) => s.setDataSaver);
  return (
    <div className="stack--sm" data-testid="data-saver">
      <div className="row row--between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Data saver</span>
        <div className="seg" role="group" aria-label="Data saver">
          <button className={`seg-btn ${!on ? 'active' : ''}`} aria-pressed={!on} onClick={() => setDataSaver(false)} data-testid="data-saver-off">Off</button>
          <button className={`seg-btn ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => setDataSaver(true)} data-testid="data-saver-on">On</button>
        </div>
      </div>
      <div className="muted-text" data-testid="data-saver-words">
        {on
          ? 'On: your lists refresh every 3 minutes, Team chat every 15 seconds, and the van’s position goes to the office every 30 seconds while moving, every minute when parked. Deliveries, job cards, signatures and Couldn’t deliver work exactly as before.'
          : 'Uses less mobile data: the lists, Team chat and the van’s position are sent less often. Deliveries, job cards and signatures are never held back.'}
      </div>
    </div>
  );
}

/**
 * v113 (DRV-05): the chime for new work, on Account → This app. On by
 * default; the phone's own notification sound and Do Not Disturb still apply
 * when the app is closed.
 */
export function NewWorkSoundSwitch() {
  const on = useAppStore((s) => s.newWorkSound);
  const set = useAppStore((s) => s.setNewWorkSound);
  return (
    <div className="stack--sm" data-testid="new-work-sound">
      <div className="row row--between" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>Sound for new work</span>
        <div className="seg" role="group" aria-label="Sound for new work">
          <button className={`seg-btn ${!on ? 'active' : ''}`} aria-pressed={!on} onClick={() => set(false)} data-testid="new-work-sound-off">Off</button>
          <button className={`seg-btn ${on ? 'active' : ''}`} aria-pressed={on} onClick={() => set(true)} data-testid="new-work-sound-on">On</button>
        </div>
      </div>
      <div className="muted-text">
        {on
          ? 'On: a short chime and a buzz when a new job reaches you while the app is open. When it is closed, the notification uses your phone’s own sound — silent mode and Do Not Disturb are respected.'
          : 'Off: no chime in the app. Notifications still use your phone’s own settings.'}
      </div>
    </div>
  );
}
