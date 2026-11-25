import { InstallCard } from '../components/InstallCard';
import { useNavigate } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { useAuthStore } from '../state/authStore';
import { getTechnicianSummary, type TechnicianSummary } from '../api/endpoints';
import { SiteEvaluationsCard } from '../components/SiteEvaluationsCard';
import { pickGreeting } from '../state/greeting';
import { PendingSyncCard } from '../components/PendingSyncCard';
import { GuideFace } from '../training/components';
import { useLiveData } from '../hooks/useLiveData';
import { OfflineNote } from '../components/OfflineNote';

const TODAY = new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });


import { RecentJobs } from '../components/RecentJobs';
import { PhoneSetupCard } from '../components/PhoneSetupCard';
export function TechnicianHomeScreen() {
  const navigate = useNavigate();
  const driver = useAuthStore((s) => s.driver);
  const greeting = useAuthStore((s) => s.greeting);

  useHeader('Puriflow technician', 'Today', false);

  /* v105: the counts as last received when there is no signal, like the lists. */
  const live = useLiveData<TechnicianSummary>('tech-summary', getTechnicianSummary);
  const summary = live.data;
  const loading = !live.loaded;

  /* PH-MENUS: the four lists, each its own; the open job cards and those closed across all four. */
  const sections = [summary?.installation, summary?.filterService, summary?.callout, summary?.dispenser];
  const openJobCards = sections.reduce((n, x) => n + (x?.inProgress ?? 0), 0);
  const completed = sections.reduce((n, x) => n + (x?.completed ?? 0), 0);
  const busiest = ([['/technician/installations', summary?.installation], ['/technician/filter-service', summary?.filterService],
    ['/technician/callouts', summary?.callout], ['/technician/dispensers', summary?.dispenser]] as const)
    .reduce((b, x) => ((x[1]?.inProgress ?? 0) > (b[1]?.inProgress ?? 0) ? x : b));
  const count = (n: number, suffix: string) => (loading ? 'Loading…' : `${n} ${suffix}`);

  const tiles = [
    {
      title: 'Installations',
      sub: 'Installations and site evaluations',
      count: count(summary?.installation.waiting ?? 0, 'waiting'),
      accent: 'var(--pf-blue-ink)',
      go: () => navigate('/technician/installations')
    },
    {
      title: 'Filter service',
      sub: 'Servicing and RO maintenance',
      count: count(summary?.filterService.waiting ?? 0, 'waiting'),
      accent: 'var(--pf-action-ink)',
      go: () => navigate('/technician/filter-service')
    },
    {
      title: 'Call-outs',
      sub: 'Call-outs, site visits, repairs',
      count: count(summary?.callout?.waiting ?? 0, 'waiting'),
      accent: 'var(--pf-red-ink)',
      go: () => navigate('/technician/callouts')
    },
    {
      title: 'Dispensers',
      sub: 'Dispenser services and cleaning',
      count: count(summary?.dispenser?.waiting ?? 0, 'waiting'),
      accent: 'var(--pf-purple-ink)',
      go: () => navigate('/technician/dispensers')
    },
    {
      title: 'Open job cards',
      sub: 'Checked in, not yet closed',
      count: count(openJobCards, 'in progress'),
      accent: 'var(--pf-amber-ink)',
      go: () => navigate(busiest[0])
    },
    {
      title: 'Completed',
      sub: 'Signed and closed job cards',
      count: count(completed, 'closed'),
      accent: 'var(--pf-green-ink)',
      go: () => navigate('/technician/filter-service')
    }
  ];

  return (
    <div className="screen screen--grid screen--home">
      <PhoneSetupCard />
      <div className="card">
        <div className="kicker">{TODAY}</div>
        <div style={{ font: '600 20px/1.3 Inter', color: 'var(--pf-brand)', marginTop: 5 }}>
          {greeting ?? pickGreeting(driver)}
        </div>
      </div>

      {/* Job-card work the phone still holds: waiting for signal, or refused by the server and kept. */}
      <PendingSyncCard kind="technician" />
      <InstallCard />
      <SiteEvaluationsCard />
      {/* v114: fuel consumption, for a technician who fills a van. */}
      <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }} data-testid="home-fuel">
        <div style={{ flex: '1 1 160px', minWidth: 0 }}>
          <div className="kicker">Fuel consumption</div>
        </div>
        <button className="btn-outline-action btn" style={{ width: 'auto' }} data-testid="home-fuel-open" onClick={() => navigate('/fuel')}>Record a fill-up</button>
      </div>

      <div className="tile-grid tile-grid--4">
        {tiles.map((t) => (
          <button key={t.title} className="tile" style={{ borderLeft: `3px solid ${t.accent}` }} onClick={t.go}>
            <div className="tile__title" style={{ color: t.accent }}>{t.title}</div>
            <div className="tile__sub">{t.sub}</div>
            <div className="tile__spacer" />
            <div className="tile__count">{t.count}</div>
          </button>
        ))}
      </div>

      <RecentJobs />
      <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }} data-testid="home-training">
        <GuideFace look="scene-tech-record" size={56} />
        <div style={{ flex: '1 1 160px', minWidth: 0 }}>
          <div className="kicker">New to the app?</div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" style={{ width: 'auto', minHeight: 48, padding: '0 16px', fontSize: 14 }} data-testid="home-training-open" onClick={() => navigate('/training')}>Tutorials</button>
          <button className="btn-outline-action btn" onClick={() => navigate('/how-it-works')}>How it works</button>
        </div>
      </div>
    </div>
  );
}
