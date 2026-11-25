import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import { LogoutButton } from './LogoutButton';
import { versionLabel } from '../state/appUpdate';
import { closeView } from './ViewBanner';

export const ROLE_NAME: Record<string, string> = { driver: 'Driver', technician: 'Technician', management: 'Management', coordinator: 'Warehouse coordinator', workshop: 'Workshop' };

/**
 * The signed-in worker, top right on every screen: their initials; tap for
 * who is signed in, "Change my password" and "Log out". There was no way
 * to log out at all before this — closing the tab was the only one.
 */
import { useBackLayer } from '../hooks/useBackLayer';
export function AccountMenu() {
  const driver = useAuthStore((s) => s.driver);
  const viewing = useAuthStore((s) => !!s.viewing);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /* v140: Back closes the menu. */
  useBackLayer(open, () => setOpen(false));

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!driver) return null;
  /* From words that start with a letter: "Office — Fourways" is OF, not O—. */
  const initials = driver.name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '•';

  return (
    <div ref={box} className="no-print" style={{ position: 'relative', flexShrink: 0 }}>
      <button
        data-testid="account-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${driver.name} — account: change my password, notifications, tutorials and training, install the app, log out`}
        title="Account — change my password, tutorials & training, install the app, log out"
        onClick={() => setOpen((o) => !o)}
        style={{ minWidth: 44, minHeight: 44, borderRadius: 22, border: '1px solid var(--pf-header-chip-line)', background: 'var(--pf-header-chip-bg)', color: 'var(--pf-header-ink)', font: '600 14px Inter', letterSpacing: '.02em', cursor: 'pointer' }}
      >
        {initials}
      </button>
      {open && (
        <div role="menu" aria-label="Account" data-testid="account-menu-panel" className="account-menu">
          <div style={{ padding: '10px 12px 8px' }}>
            <div style={{ font: '600 15px/1.3 Inter', color: 'var(--pf-ink)' }}>{driver.name}</div>
            <div className="muted-text" style={{ marginTop: 2 }}>
              {ROLE_NAME[driver.role] ?? driver.role}{driver.loginCode ? ` · ${driver.loginCode}` : ''}
            </div>
          </div>
          <div style={{ height: 1, background: 'var(--pf-hairline)', margin: '4px 0' }} />
          {!viewing && (
            <button role="menuitem" className="menu-item" onClick={() => { setOpen(false); navigate('/account'); }}>
              Change my password
            </button>
          )}
          {/* v98: notifications on this phone, for the people the app sends them to. */}
          {(driver.role === 'driver' || driver.role === 'technician') && (
            <button role="menuitem" className="menu-item" data-testid="menu-notifications" onClick={() => { setOpen(false); navigate('/account#notifications'); }}>
              Notifications
            </button>
          )}
          {/* v114: fuel consumption, for whoever fills a van. */}
          {(driver.role === 'driver' || driver.role === 'technician') && (
            <button role="menuitem" className="menu-item" data-testid="menu-fuel" onClick={() => { setOpen(false); navigate('/fuel'); }}>
              Fuel consumption
            </button>
          )}
          <button role="menuitem" className="menu-item" data-testid="menu-training" onClick={() => { setOpen(false); navigate('/training'); }}>
            Tutorials & training
          </button>
          {/* Ops v192.12: the SOPs for this login's work. */}
          <button role="menuitem" className="menu-item" data-testid="menu-sops" onClick={() => { setOpen(false); navigate('/sops'); }}>
            SOPs
          </button>
          {/* Always here, installed or not (v88): the steps for this device,
              and the QR code and link for a driver's phone. */}
          <button role="menuitem" className="menu-item" data-testid="menu-install" onClick={() => { setOpen(false); navigate('/install'); }}>
            Install the app
          </button>
          {viewing ? (
            <button role="menuitem" className="menu-item" data-testid="menu-view-close"
              onClick={async () => { setOpen(false); await closeView(); navigate('/mgmt/passwords', { replace: true }); }}>
              Close this view
            </button>
          ) : <LogoutButton variant="menu" onClose={() => setOpen(false)} />}
          <div className="muted-text" data-testid="menu-version" style={{ padding: '8px 12px 4px', fontSize: 11.5 }}>
            Version {versionLabel()}
          </div>
        </div>
      )}
    </div>
  );
}
