import { useEffect, useState } from 'react';
import { numText } from '@puriflow/shared';
/* The delivery month (25th–24th): from 25 September the round is October's, as on the run sheet. */
import { deliveryMonthWords } from '../../state/deliveryMonthWords';
import { InstallCard } from '../../components/InstallCard';
import { useNavigate } from 'react-router-dom';
import type { DashboardMetrics } from '@puriflow/shared';
import { useHeader } from '../../state/chromeStore';
import { useLabel } from '../../state/contentLabelsStore';
import { useSummaryStore } from '../../state/summaryStore';
import { checkOfficeLink, getDashboardMetrics, getOfficeLinkStatus, getRoundProgress, listCustomers, type OfficeLinkCheck, type OfficeLinkStatus } from '../../api/endpoints';
import { useContentLabelsStore } from '../../state/contentLabelsStore';
import { useAuthStore } from '../../state/authStore';
import { pickGreeting } from '../../state/greeting';


export function MgmtOverviewScreen() {
  const navigate = useNavigate();
  const driver = useAuthStore((s) => s.driver);
  const greeting = useAuthStore((s) => s.greeting);
  const appLabel = useLabel('app');
  useHeader(`${appLabel} — management`, 'Operations overview', false);
  const setCustomersCount = useSummaryStore((s) => s.setCustomersCount);
  const overrideCount = Object.keys(useContentLabelsStore((s) => s.labels)).length;

  const [progress, setProgress] = useState({ total: 0, done: 0 });
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [customerCount, setCustomerCount] = useState(0);
  /* The link to the office: what the last sends said, and a test of it now. */
  const [link, setLink] = useState<OfficeLinkStatus | null>(null);
  const [check, setCheck] = useState<OfficeLinkCheck | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    getRoundProgress().then(setProgress);
    getDashboardMetrics().then(setMetrics);
    listCustomers().then((r) => setCustomerCount(r.customers.length));
    getOfficeLinkStatus().then(setLink).catch(() => setLink(null));
  }, []);
  async function testLink() {
    setTesting(true);
    try { setCheck(await checkOfficeLink()); getOfficeLinkStatus().then(setLink).catch(() => undefined); }
    catch (e) { setCheck({ configured: true, host: link?.host ?? null, ok: false, status: 0, ms: 0, verdict: 'error', message: e instanceof Error ? e.message : 'The test could not run.' }); }
    finally { setTesting(false); }
  }
  const when = (iso: string) => new Date(iso).toLocaleString('en-ZA', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

  useEffect(() => setCustomersCount(customerCount), [customerCount, setCustomersCount]);

  const tiles = [
    { title: 'Customer records', sub: 'Addresses, contact details, quotas and water type', count: `${customerCount} customers`, accent: 'var(--pf-blue-ink)', go: () => navigate('/mgmt/customers') },
    { title: 'Driver tracking', sub: 'Live position, vehicle and delivery status', count: '2 drivers', accent: 'var(--pf-action-ink)', go: () => navigate('/mgmt/tracking') },
    { title: 'Content editor', sub: 'Headers, section names and field labels', count: `${overrideCount} ${overrideCount === 1 ? 'override' : 'overrides'}`, accent: 'var(--pf-purple-ink)', go: () => navigate('/mgmt/content') }
  ];

  const pct = metrics?.collectionRate;
  const refillHues = ['var(--pf-action-ink)', 'var(--pf-blue-ink)', 'var(--pf-purple-ink)', 'var(--pf-green-ink)', 'var(--pf-sky)', 'var(--pf-amber-ink)'];

  return (
    <div className="screen screen--grid screen--home">
      <div className="card">
        <div className="kicker">Today</div>
        <div style={{ font: '600 20px/1.3 Inter', color: 'var(--pf-brand)', marginTop: 5 }}>{greeting ?? pickGreeting(driver)}</div>
        <hr className="fade-rule" />
        <div style={{ font: '500 13px Inter', color: 'var(--pf-ink)' }}>{deliveryMonthWords().month} monthly round</div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: progress.total ? `${Math.round((progress.done / progress.total) * 100)}%` : '0%' }} />
        </div>
        <div className="muted-text" style={{ marginTop: 8 }}>
          {progress.done} of {progress.total} rental stops completed · {progress.total - progress.done} remaining
        </div>
      </div>

      <InstallCard />

      <div className="tile-grid tile-grid--3">
        {tiles.map((t) => (
          <button key={t.title} className="tile" style={{ borderLeft: `3px solid ${t.accent}` }} onClick={t.go}>
            <div className="tile__title" style={{ color: t.accent }}>{t.title}</div>
            <div className="tile__sub">{t.sub}</div>
            <div className="tile__spacer" />
            <div className="tile__count">{t.count}</div>
          </button>
        ))}
      </div>

      {/* The link to the office. Completions, counts and the day go over it; when
          nothing arrives at the office, this says why in words. */}
      <div className="card stack--sm" data-testid="office-link">
        <div className="row row--between" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="kicker">Link to the office{link?.host ? ` · ${link.host}` : ''}</div>
          <button className="btn-outline-action btn" onClick={testLink} disabled={testing}>{testing ? 'Testing — up to a minute if the office was asleep…' : 'Test the link'}</button>
        </div>
        {link && !link.configured && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }}>Not configured: OPS_FULFILLMENT_WEBHOOK_URL or OPS_CALLBACK_SIGNING_SECRET is missing on this server in Render.</div>}
        {check && <div className="muted-text" style={{ color: check.ok ? 'var(--pf-green-ink)' : 'var(--pf-red-ink)' }}>{check.message}</div>}
        {link && (
          <div className="muted-text">
            {link.attempts.length === 0 && link.events.length === 0 ? 'Nothing has been sent to the office yet.' : null}
            {link.attempts.slice(0, 3).map((a, i) => (
              <div key={`a${i}`}>{when(a.at)} · completion {a.reference}: {a.ok ? 'received by the office' : `not received${a.status ? ` (office answered ${a.status})` : a.error ? ` (${a.error})` : ''}`}</div>
            ))}
            {link.events.slice(0, 3).map((e, i) => (
              <div key={`e${i}`}>{when(e.at)} · {e.kind}: {e.deliveredAt ? 'received by the office' : `waiting${e.error ? ` (${e.error})` : ''}, ${e.attempts} ${e.attempts === 1 ? 'try' : 'tries'} — sent again every few minutes`}</div>
            ))}
          </div>
        )}
      </div>

      {metrics && (
        <div className="metrics">
          <div className="card stack m-rate">
            <div className="kicker">Bottle collection rate</div>
            <div className="row" style={{ gap: 14 }}>
              <div
                style={{
                  width: 96,
                  height: 96,
                  borderRadius: '50%',
                  flexShrink: 0,
                  display: 'grid',
                  placeItems: 'center',
                  background: `conic-gradient(var(--pf-action) 0turn ${(pct ?? 0) / 100}turn, var(--pf-inset) ${(pct ?? 0) / 100}turn 1turn)`
                }}
              >
                <div style={{ width: 70, height: 70, borderRadius: '50%', background: 'var(--pf-surface)', display: 'grid', placeItems: 'center' }}>
                  <div style={{ font: '700 20px Inter', color: 'var(--pf-ink)' }}>{pct === null ? '—' : `${pct}%`}</div>
                </div>
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ font: '500 13px/1.45 Inter', color: 'var(--pf-ink)' }}>
                  {metrics.bottlesDelivered > 0 ? `${metrics.bottlesCollected} of ${metrics.bottlesDelivered} bottles returned` : 'No deliveries completed yet'}
                </div>
                <div className="muted-text" style={{ marginTop: 5 }}>
                  {metrics.bottlesDelivered > 0 ? `${metrics.bottlesDelivered - metrics.bottlesCollected} bottles still out with customers this round` : 'The rate appears once the first stop is completed.'}
                </div>
              </div>
            </div>
          </div>

          <div className="card stack--sm m-avg">
            <div className="kicker">Average bottles per delivery</div>
            <div style={{ font: '700 34px Inter', color: 'var(--pf-action-ink)' }}>{metrics.avgBottlesPerDelivery ?? '—'}</div>
            <div className="muted-text">{metrics.completedStops > 0 ? `Across ${metrics.completedStops} completed ${metrics.completedStops === 1 ? 'stop' : 'stops'}` : 'No completed stops yet'}</div>
            <div className="tile__spacer" />
            <div style={{ display: 'flex', gap: 3, alignItems: 'flex-end', height: 44 }}>
              {(metrics.deliverySpark.length ? metrics.deliverySpark : [0, 0, 0, 0, 0, 0, 0, 0]).map((v, i) => {
                const max = Math.max(...(metrics.deliverySpark.length ? metrics.deliverySpark : [1]), 1);
                return <div key={i} style={{ flex: 1, borderRadius: '2px 2px 0 0', background: 'var(--pf-action)', height: `${Math.max(6, Math.round((v / max) * 100))}%`, opacity: v === 0 ? 0.22 : 1 }} />;
              })}
            </div>
            <div style={{ font: '400 11px Inter', color: 'var(--pf-muted)' }}>Bottles per completed stop, in order of completion</div>
          </div>

          {/* The two area tables. One area can dwarf the rest (Dainfern at
              27 000 L against Bryanston's 500), which left every other bar a
              dot and the rows reading squashed on a laptop (the office, 27
              September). Each row is now name | bar | figure with the bar
              running the width of the row, a floor so a small area still
              shows, the share printed beside the figure, and the biggest
              areas first. */}
          <div className="card stack m-water">
            <div className="kicker">Water delivered by area</div>
            <div className="area-table">
              {[...metrics.areaLitres].sort((a, b) => b.litres - a.litres).map((a) => {
                const max = Math.max(...metrics.areaLitres.map((x) => x.litres), 1);
                const total = metrics.areaLitres.reduce((n, x) => n + x.litres, 0);
                const share = total > 0 ? Math.round((a.litres / total) * 100) : 0;
                return (
                  <div key={a.name} className="area-row">
                    <div className="area-row__name">{a.name}</div>
                    <div className="area-row__track"><div className="area-row__bar" style={{ width: `${a.litres > 0 ? Math.max(3, Math.round((a.litres / max) * 100)) : 0}%`, background: 'var(--pf-blue-ink)' }} /></div>
                    <div className="area-row__value">{a.litres > 0 ? `${numText(a.litres, 0, 1)} L` : '—'}<span className="area-row__share">{a.litres > 0 ? ` · ${share}%` : ''}</span></div>
                  </div>
                );
              })}
            </div>
            <div style={{ font: '400 11px Inter', color: 'var(--pf-muted)' }}>Litres delivered this round, 18.9L per bottle · largest first</div>
          </div>

          <div className="card stack m-refill">
            <div className="kicker">Refill demand by area</div>
            <div className="area-table">
              {[...metrics.areaRefills].sort((a, b) => b.count - a.count).map((a, i) => {
                const max = Math.max(...metrics.areaRefills.map((x) => x.count), 1);
                const total = metrics.areaRefills.reduce((n, x) => n + x.count, 0);
                const share = total > 0 ? Math.round((a.count / total) * 100) : 0;
                return (
                  <div key={a.name} className="area-row">
                    <div className="area-row__name">{a.name}</div>
                    <div className="area-row__track"><div className="area-row__bar" style={{ width: `${a.count > 0 ? Math.max(3, Math.round((a.count / max) * 100)) : 0}%`, background: refillHues[i % refillHues.length] }} /></div>
                    <div className="area-row__value">{a.count} {a.count === 1 ? 'order' : 'orders'}<span className="area-row__share">{a.count > 0 ? ` · ${share}%` : ''}</span></div>
                  </div>
                );
              })}
            </div>
            <div style={{ font: '400 11px Inter', color: 'var(--pf-muted)' }}>
              {metrics.refillTotal > 0 ? `${metrics.refillTotal} ${metrics.refillTotal === 1 ? 'refill order' : 'refill orders'} outside the monthly round · largest first` : 'No refill orders received'}
            </div>
          </div>

          <div className="card stack m-exposure">
            <div className="kicker">Bottle account exposure</div>
            <div className="exposure-tiles">
              {[
                { count: metrics.exposure.owing, label: `${metrics.exposure.owing === 1 ? 'customer owes' : 'customers owe'} Puriflow bottles`, style: { background: 'var(--pf-navy)', color: 'var(--pf-on-navy)' } },
                { count: metrics.exposure.owed, label: `Puriflow owes ${metrics.exposure.owed === 1 ? 'this customer' : 'these customers'} bottles`, style: { background: 'var(--pf-red-bg)', color: 'var(--pf-red-ink)', border: '1px solid var(--pf-red-line)' } },
                { count: metrics.exposure.square, label: `${metrics.exposure.square === 1 ? 'customer' : 'customers'} square`, style: { background: 'var(--pf-green-bg)', color: 'var(--pf-green-ink)', border: '1px solid var(--pf-green-line)' } }
              ].map((e) => (
                <div key={e.label} className="exposure-tile" style={e.style}>
                  <div className="exposure-tile__count">{e.count}</div>
                  <div className="exposure-tile__label">{e.label}</div>
                </div>
              ))}
            </div>
            <div className="muted-text">
              {metrics.exposure.netOut === 0 ? 'The bottle account is square across all customers.' : metrics.exposure.netOut > 0 ? `${metrics.exposure.netOut} bottles net are out with customers.` : `${Math.abs(metrics.exposure.netOut)} bottles net are owed back to customers.`}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
