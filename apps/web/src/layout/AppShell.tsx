import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../state/authStore';
import { useChromeStore } from '../state/chromeStore';
import { useSummaryStore } from '../state/summaryStore';
import { useContentLabelsStore, useLabel } from '../state/contentLabelsStore';
import { ThemeToggle } from '../components/ThemeToggle';
import { AccountMenu } from '../components/AccountMenu';
import { HelpButton, TrainingLayer } from '../training/components';
import { useTeamChatStore, useTeamChatUnread } from '../state/teamChatStore';
import { useNavCounts } from '../hooks/useNavCounts';
import { useEffect } from 'react';
import { resumeDuty } from '../state/dutyStore';
import { resyncPush } from '../state/push';
import { PushNudge } from '../components/PushCard';
import { ViewBanner } from '../components/ViewBanner';
import { ExtraTimeBanner } from '../components/ExtraTimeCard';

function DriverNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const { rentalsTotal, rentalsDone, pendingRefills, pendingBranded, pendingProducts } = useSummaryStore();
  const runTab = useLabel('runTab');
  const refillTab = useLabel('refillTab');
  const brandedTab = useLabel('brandedTab');
  const productTab = useLabel('productTab');

  /* Five sections rather than four. Branded water and product orders were
     two headings inside one "Other" list; they are different work, they
     are counted separately by the office, and a branded order can be a
     collection rather than a delivery — which is not a distinction that
     survives being buried in a shared list. */
  const items = [
    { label: 'Home', count: 'Today', path: '/dashboard' },
    { label: runTab, count: `${rentalsDone}/${rentalsTotal}`, path: '/run-sheet', todo: Math.max(0, rentalsTotal - rentalsDone) },
    { label: refillTab, count: `${pendingRefills} waiting`, path: '/refill', todo: pendingRefills },
    { label: brandedTab, count: `${pendingBranded} waiting`, path: '/branded', todo: pendingBranded },
    { label: productTab, count: `${pendingProducts} waiting`, path: '/products', todo: pendingProducts }
  ];

  return (
    <div className="bottom-nav no-print">
      {items.map((n) => {
        const active = location.pathname === n.path;
        return (
          <button key={n.path} className="nav-btn" data-nav={n.path} style={active ? { color: 'var(--pf-brand)', background: 'var(--pf-neutral-bg)' } : undefined} onClick={() => navigate(n.path)}>
            <span className="nav-btn__label">{n.label}</span>
            <span className="nav-btn__count" data-testid={`nav-count-${n.path.slice(1) || 'home'}`}>{n.count}</span>
            {/* L1 (LOG-12): one count per queue — said in words under the name (kept current by useNavCounts); the
                second badge with the same number is gone. */}
          </button>
        );
      })}
    </div>
  );
}

function ManagementNav() {
  const navigate = useNavigate();
  const location = useLocation();
  const { customersCount, gpsOn } = useSummaryStore();
  const labelOverridesCount = useContentLabelsStore((s) => Object.keys(s.labels).length);

  const items = [
    { label: 'Overview', count: 'Today', path: '/mgmt' },
    { label: 'Customers', count: `${customersCount} records`, path: '/mgmt/customers' },
    { label: 'Tracking', count: gpsOn ? 'live' : '2 drivers', path: '/mgmt/tracking' },
    { label: 'Content', count: `${labelOverridesCount} ${labelOverridesCount === 1 ? 'edit' : 'edits'}`, path: '/mgmt/content' },
    /* v113 (DRV-11): who did what, and when they signed in. */
    { label: 'History', count: 'Work · sign-ins', path: '/mgmt/history' },
    /* v99: logins are added and renamed here too, not only reset. */
    { label: 'Team logins', count: 'Settings', path: '/mgmt/passwords' },
    /* Only registered devices (the owner, 14 November 2026): the phones and computers that may open the app. */
    { label: 'Devices', count: 'Settings', path: '/mgmt/devices' }
  ];

  return (
    <div className="bottom-nav no-print">
      {items.map((n) => {
        const active = location.pathname === n.path || (n.path === '/mgmt/customers' && location.pathname.startsWith('/mgmt/customers'));
        return (
          <button key={n.path} className="nav-btn" data-nav={n.path} style={active ? { color: 'var(--pf-action-ink)', background: 'var(--pf-action-bg)' } : undefined} onClick={() => navigate(n.path)}>
            <span className="nav-btn__label">{n.label}</span>
            <span className="nav-btn__count">{n.count}</span>
          </button>
        );
      })}
    </div>
  );
}

/* v105: the Warehouse Coordinator — the count, the team chat, and their account.
   Ops v148: the Workshop — its repairs, the team chat, and their account. */
function CoordinatorNav({ workshop = false }: { workshop?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const items = [
    workshop ? { label: 'Repairs', path: '/workshop' } : { label: 'Warehouse count', path: '/warehouse' },
    { label: 'Team chat', path: '/chat' },
    { label: 'Account', path: '/account' }
  ];
  return (
    <div className="bottom-nav no-print">
      {items.map((n) => {
        const active = location.pathname === n.path;
        return (
          <button key={n.path} className="nav-btn" data-nav={n.path} style={active ? { color: 'var(--pf-action-ink)', background: 'var(--pf-action-bg)' } : undefined} onClick={() => navigate(n.path)}>
            <span className="nav-btn__label">{n.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function TechnicianNav() {
  const navigate = useNavigate();
  const location = useLocation();
  /* v113 (WT-15): how many jobs each section holds, without opening it. */
  const { techFilterService, techInstallations, techCallouts, techDispensers } = useSummaryStore();

  // Deliberately separate sections, not one merged list — filter servicing, installations, call-outs and dispenser
  // services are different jobs, and mixing them invites a technician completing the wrong kind of stop by mistake.
  // PH-MENUS (the owner, 15 November): five menus, each job in exactly one, each with its own count.
  /* Five across a phone: each a short name on the bar (the full name is the button's own, and the wide screen's
     sidebar shows it); the count is said under it, so no badge sits on the words. */
  const items = [
    { label: 'Home', short: 'Home', path: '/technician', count: 'Today' },
    { label: 'Installations', short: 'Installs', path: '/technician/installations', count: `${techInstallations} to do` },
    { label: 'Filter service', short: 'Filters', path: '/technician/filter-service', count: `${techFilterService} to do` },
    { label: 'Call-outs', short: 'Call-outs', path: '/technician/callouts', count: `${techCallouts} to do` },
    { label: 'Dispensers', short: 'Dispensers', path: '/technician/dispensers', count: `${techDispensers} to do` }
  ];

  return (
    <div className="bottom-nav no-print">
      {items.map((n) => {
        const active = location.pathname === n.path;
        return (
          <button key={n.path} className="nav-btn" data-nav={n.path} aria-label={`${n.label}, ${n.count}`} aria-current={active ? 'page' : undefined}
            style={active ? { color: 'var(--pf-action-ink)', background: 'var(--pf-action-bg)' } : undefined} onClick={() => navigate(n.path)}>
            <span className="nav-btn__label nav-btn__label--short" aria-hidden="true">{n.short}</span>
            <span className="nav-btn__label nav-btn__label--full" aria-hidden="true">{n.label}</span>
            <span className="nav-btn__count" aria-hidden="true" data-testid={`nav-count-${n.path.split('/').pop()}`}>{n.count}</span>
          </button>
        );
      })}
    </div>
  );
}

function ChatButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const unread = useTeamChatStore((s) => s.unread);
  useTeamChatUnread();
  const here = location.pathname === '/chat';
  return (
    <button type="button" className="chat-top" data-testid="chat-open" aria-label={unread ? `Team chat, ${unread} new` : 'Team chat'}
      aria-current={here ? 'page' : undefined} onClick={() => { if (!here) navigate('/chat'); }}>
      <span aria-hidden="true">💬</span>
      {unread > 0 && <span className="chat-top__badge" data-testid="chat-unread">{unread > 99 ? '99+' : unread}</span>}
    </button>
  );
}

export function AppShell() {
  const navigate = useNavigate();
  const location = useLocation();
  const driver = useAuthStore((s) => s.driver);
  /* Ops v192.11: a worker's view opened by Management only reads — no notifications filed, no duty, no welcome. */
  const viewing = useAuthStore((s) => !!s.viewing);
  const { kicker, title, showBack } = useChromeStore();
  /* v113 (DRV-03, WT-15): the menu's counts, kept current wherever the person is. */
  useNavCounts(driver?.role);
  /* v113 (DRV-04): this phone's notifications filed with whoever is signed in. */
  useEffect(() => {
    if (viewing) return;
    if (driver?.role === 'driver' || driver?.role === 'technician') void resyncPush();
  }, [driver?.id, driver?.role, viewing]);
  /* v159: the app opened again after the phone closed it while locked: still on duty. */
  useEffect(() => { if (!viewing) resumeDuty(driver?.id); }, [driver?.id, viewing]);
  const isNote = location.pathname.startsWith('/note/') || location.pathname.startsWith('/jobcard-note/');

  return (
    <div className={isNote ? 'app-shell app-shell--bare' : 'app-shell'}>
      {!isNote && <ViewBanner />}
      {!isNote && !viewing && <ExtraTimeBanner role={driver?.role} />}
      {!isNote && (
        <div className="app-header no-print">
          {showBack ? (
            <button className="back-btn" onClick={() => navigate(-1)}>
              ‹ Back
            </button>
          ) : (
            /* v99: the Driver App's logo (the office's of 4 October) where there is no Back. */
            <img className="header-mark" src="/assets/app-mark.png" alt="" aria-hidden="true" width={34} height={34} data-testid="app-mark" />
          )}
          <div className="header-text">
            <div className="header-kicker">{kicker}</div>
            <div className="header-title">{title}</div>
          </div>
          {/* Ops v99 (§17): the team chat with the office, and what is new in it. */}
          <ChatButton />
          {/* v98: Help me lives here, not over the screen's own buttons. */}
          <HelpButton />
          <ThemeToggle />
          <AccountMenu />
        </div>
      )}
      <div className="scroll-area">
        {/* v132: while notifications are off, every screen says so (not Account, which has the switch). */}
        {!isNote && !viewing && (driver?.role === 'driver' || driver?.role === 'technician') && location.pathname !== '/account' && <PushNudge />}
        <Outlet />
      </div>
      {!isNote &&
        (driver?.role === 'management' ? <ManagementNav /> : driver?.role === 'technician' ? <TechnicianNav /> : driver?.role === 'coordinator' ? <CoordinatorNav />
          : driver?.role === 'workshop' ? <CoordinatorNav workshop /> : <DriverNav />)}
      {/* The guide: the tour, the welcome at the first sign-in, the Help panel. */}
      {!isNote && !viewing && <TrainingLayer />}
    </div>
  );
}
