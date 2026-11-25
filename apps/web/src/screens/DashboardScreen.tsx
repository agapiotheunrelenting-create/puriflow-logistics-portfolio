import { useEffect, useState } from 'react';
import { randText } from '@puriflow/shared';
/* The delivery month (25th–24th): from 25 September the round is October's, as on the run sheet. */
import { deliveryMonthWords } from '../state/deliveryMonthWords';
import { InstallCard } from '../components/InstallCard';
import { useNavigate } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { useSummaryStore } from '../state/summaryStore';
import { useAuthStore } from '../state/authStore';
import { useLabel } from '../state/contentLabelsStore';
import { endOfDay, getDaySummary, getMyExposure, getOrdersByKind, getRound, searchCustomers, type CustomerSearchResult, type DaySummary, type Exposure } from '../api/endpoints';
import { loadWithCopy } from '../state/offlineCopy';
import { DaySummaryCard, DutySheet } from '../components/DutySheet';
import type { RoundArea } from '../api/endpoints';
import { useDutyTracking } from '../hooks/useDutyTracking';
import { pickGreeting } from '../state/greeting';
import { PendingSyncCard } from '../components/PendingSyncCard';
import { GuideFace } from '../training/components';
import { useAppStore } from '../state/appStore';

const TODAY = new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

import { RecentJobs } from '../components/RecentJobs';
import { getCollections } from '../api/endpoints';
import { useLiveData } from '../hooks/useLiveData';
import { PhoneSetupCard } from '../components/PhoneSetupCard';
import { NextUp } from '../components/NextUp';
export function DashboardScreen() {
  /* Ops v195: the supplier collections sent to this driver. */
  const collections = useLiveData('supply-collections', getCollections, 5 * 60_000);
  const toCollect = (collections.data?.collections ?? []).filter((k) => k.status === 'sent').length;
  const navigate = useNavigate();
  const driver = useAuthStore((s) => s.driver);
  const vehicleRegistration = useAuthStore((s) => s.vehicleRegistration);
  const greeting = useAuthStore((s) => s.greeting);
  const appLabel = useLabel('app');
  const runLabel = useLabel('run');
  const refillLabel = useLabel('refill');
  const brandedLabel = useLabel('branded');
  const productLabel = useLabel('product');
  const setRentals = useSummaryStore((s) => s.setRentals);
  const setPendingRefills = useSummaryStore((s) => s.setPendingRefills);
  const setPendingBranded = useSummaryStore((s) => s.setPendingBranded);
  const setPendingProducts = useSummaryStore((s) => s.setPendingProducts);

  useHeader(appLabel, 'Today', false);

  /* L1 (LOG-12): one count for the home and the menu — the server's (hooks/useNavCounts.ts, counted over exactly what
     the lists show). The lists' saved copies only fill in when no count from the server has come yet (no signal when
     the app opened); they never overwrite it. */
  const rentalsTotal = useSummaryStore((s) => s.rentalsTotal);
  const rentalsDone = useSummaryStore((s) => s.rentalsDone);
  const [exposure, setExposure] = useState<Exposure | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CustomerSearchResult[]>([]);
  const duty = useDutyTracking();
  const dataSaver = useAppStore((s) => s.dataSaver);
  /* Going on duty offers the van-load count (optional: a supplier run has
     no bottles to count — the office, 27 September); going off duty asks
     for the return count when a load was counted, else offers "nothing on
     the van" as one tap. */
  const [sheet, setSheet] = useState<null | 'load' | 'return' | 'off'>(null);
  const [busyDay, setBusyDay] = useState(false);
  const [dayErr, setDayErr] = useState('');
  const [daySummary, setDaySummary] = useState<DaySummary | null>(null);
  /* The driver's own record: what was counted and sent to the office today. */
  const [today, setToday] = useState<DaySummary | null>(null);
  const refreshToday = () => getDaySummary().then((r) => setToday(r.summary)).catch(() => undefined);
  /* A load is open when it was counted and not counted back since: the latest
     load is newer than the latest return. A second trip counts a new load. */
  const openLoad = !!today?.sent?.load
    && (!today.sent.back || new Date(today.sent.back.at).getTime() < new Date(today.sent.load.at).getTime());
  useEffect(() => { refreshToday(); }, [sheet, daySummary]);

  useEffect(() => {
    /* The same copies the lists keep, so the counts read with no signal too — only until the server's count comes. */
    const noCount = () => !useSummaryStore.getState().countsAt;
    const open = (orders: { order: { status: string } }[]) => orders.filter((o) => o.order.status !== 'completed').length;
    loadWithCopy('round', getRound).then((r) => {
      if (!noCount()) return;
      const areas: RoundArea[] = r.data.areas;
      setRentals(areas.reduce((a, ar) => a + ar.stops.length, 0), areas.reduce((a, ar) => a + ar.stops.filter((st) => st.order.status === 'completed').length, 0));
    }).catch(() => undefined);
    loadWithCopy('orders:refill:', () => getOrdersByKind('refill'))
      .then((r) => { if (noCount()) setPendingRefills(open(r.data.orders)); }).catch(() => undefined);
    loadWithCopy('orders:other:branded_water', () => getOrdersByKind('other', 'branded_water'))
      .then((r) => { if (noCount()) setPendingBranded(open(r.data.orders)); }).catch(() => undefined);
    loadWithCopy('orders:other:product', () => getOrdersByKind('other', 'product'))
      .then((r) => { if (noCount()) setPendingProducts(open(r.data.orders)); }).catch(() => undefined);
    getMyExposure().then(setExposure).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    const handle = setTimeout(() => {
      searchCustomers(query.trim()).then((r) => setResults(r.results));
    }, 200);
    return () => clearTimeout(handle);
  }, [query]);


  const tiles = [
    { title: runLabel, sub: 'Monthly round grouped by area', count: '', accent: 'var(--pf-action-ink)', go: () => navigate('/run-sheet') },
    { title: refillLabel, sub: 'Orders received from WhatsApp', count: '', accent: 'var(--pf-blue-ink)', go: () => navigate('/refill') },
    { title: brandedLabel, sub: 'Custom branded water to deliver', count: '', accent: 'var(--pf-amber-ink)', go: () => navigate('/branded') },
    { title: productLabel, sub: 'Dispensers, stands, spares and packs', count: '', accent: 'var(--pf-amber-ink)', go: () => navigate('/products') },
    { title: 'Completed today', sub: 'Signed proof-of-delivery records', count: `${today?.stops ?? 0} ${today?.stops === 1 ? 'delivery' : 'deliveries'}`, accent: 'var(--pf-green-ink)', go: () => navigate('/run-sheet') }
  ];

  const exposureLines = exposure
    ? [
        { count: exposure.owing, label: `${exposure.owing === 1 ? 'customer owes' : 'customers owe'} Puriflow bottles`, c: 'var(--pf-blue-ink)' },
        { count: exposure.owed, label: `Puriflow owes ${exposure.owed === 1 ? 'this customer' : 'these customers'} bottles`, c: 'var(--pf-red-ink)' },
        { count: exposure.square, label: `${exposure.square === 1 ? 'customer' : 'customers'} square`, c: 'var(--pf-green-ink)' }
      ]
    : [];

  return (
    <div className="screen screen--grid screen--home">
      <PhoneSetupCard />
      <div className="card">
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div className="kicker">{TODAY}</div>
            <div style={{ font: '600 20px/1.3 Inter', color: 'var(--pf-brand)', marginTop: 5 }}>{greeting ?? pickGreeting(driver)}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>Vehicle</div>
            <div style={{ font: '600 15px Inter', letterSpacing: '.04em', color: 'var(--pf-ink)', marginTop: 4 }}>{vehicleRegistration ?? '—'}</div>
          </div>
        </div>
        <div className="row row--between" style={{ marginTop: 12, flexWrap: 'wrap' }}>
          <span data-testid="duty-chip" className={`chip ${duty.on ? (duty.lastFixAt && duty.lastSend?.ok !== false ? 'chip--completed' : 'chip--inprogress') : 'chip--pending'}`}>
            {!duty.on ? 'Off duty' : !duty.lastFixAt ? 'On duty — waiting for a location fix…' : duty.lastSend && !duty.lastSend.ok
              ? (duty.lastSend.status ? `On duty — the last position was refused (${duty.lastSend.status})` : 'On duty — no signal')
              : 'On duty — location shared'}
            {/* V10.1 A1: positions taken with no signal, kept on the phone until they go. */}
            {duty.on && duty.kept > 0 ? ` · ${duty.kept} position${duty.kept === 1 ? '' : 's'} waiting to send` : ''}
          </span>
          <button data-testid="duty-toggle" className={duty.on ? 'btn-danger-outline btn' : 'btn-outline-action btn'} onClick={() => { const wasOn = duty.on; void duty.toggle(); setSheet(wasOn ? 'off' : null); setDaySummary(null); }}>
            {duty.on ? 'Go off duty' : 'Go on duty'}
          </button>
        </div>
        {duty.err && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }}>{duty.err}</div>}
        {dataSaver && <div className="muted-text" data-testid="data-saver-note">Data saver is on: lists refresh every 3 minutes. Account → This app to turn it off.</div>}
        <hr className="fade-rule" />
        <div style={{ font: '500 13px Inter', color: 'var(--pf-ink)' }}>{deliveryMonthWords().month} monthly round</div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: rentalsTotal ? `${Math.round((rentalsDone / rentalsTotal) * 100)}%` : '0%' }} />
        </div>
        <div className="muted-text" style={{ marginTop: 8 }}>
          {rentalsDone} of {rentalsTotal} rental stops completed · {rentalsTotal - rentalsDone} remaining
        </div>
      </div>

      {/* Duty itself switched on the tap above. The load count is offered, not
          forced: a van off to a supplier has no bottles to count. */}
      {sheet === 'load' && (
        <DutySheet mode="load" onCancel={() => setSheet(null)} onDone={() => setSheet(null)} />
      )}
      {duty.on && sheet === null && today && !openLoad && (
        <div className="card row row--between" style={{ alignItems: 'center', flexWrap: 'wrap' }} data-testid="load-reminder">
          <div>
            <div className="kicker">Bottles on the van?</div>
            <div className="muted-text" style={{ marginTop: 4 }}>Not needed on a supplier run.</div>
          </div>
          <button className="btn-outline-action btn" onClick={() => setSheet('load')}>Count the load</button>
        </div>
      )}
      {/* Off duty: the count goes with the day when a load is still open (counted
          and not yet counted back); a van that carried no bottles, or was already
          counted back, sends the day in one tap. Asking again for a van already
          counted back booked the same bottles into the store twice (debug pass). */}
      {sheet === 'off' && (openLoad || today === null ? (
        <DutySheet mode="return" onCancel={() => setSheet(null)} onDone={(s) => { setSheet(null); setDaySummary(s ?? null); }} />
      ) : (
        <div className="card stack--sm" data-testid="nothing-on-van">
          <div className="kicker">{today?.sent?.back ? 'Off duty — the van is already counted back' : 'Off duty — was anything on the van?'}</div>
          <div className="muted-text">
            {today?.sent?.back
              ? `The van was counted back at ${new Date(today.sent.back.at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })} and nothing was loaded since.`
              : 'No load was counted today.'}
          </div>
          {dayErr && <div className="muted-text" style={{ color: 'var(--pf-red-ink)' }} data-testid="day-error">{dayErr}</div>}
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button className="btn btn-primary" disabled={busyDay} onClick={async () => {
              setBusyDay(true); setDayErr('');
              try { const r = await endOfDay(); setSheet(null); setDaySummary(r.summary); }
              catch (e) { setDayErr(`The day could not be sent (${e instanceof Error ? e.message : 'no connection'}). Nothing was lost — try again.`); }
              finally { setBusyDay(false); }
            }}>{today?.sent?.back ? 'Send the day' : 'Nothing on the van — send the day'}</button>
            <button className="btn-outline-action btn" disabled={busyDay} onClick={() => setSheet('return')}>{today?.sent?.back ? 'Count again' : 'Count what came back'}</button>
          </div>
        </div>
      ))}
      {/* What this phone has sent to the office today, so the driver keeps
          their own record — and the van's bottles for the day, worked from
          the load count and the signed deliveries. Side by side on a laptop. */}
      {today?.sent && (today.sent.load || today.sent.back || today.sent.daySentAt || today.bottlesOut > 0) && (
      <div className="pair-grid">
        <div className="card" data-testid="van-today">
          <div className="kicker">Van bottles today</div>
          <div className="van-today">
            {[
              { label: 'Loaded (full)', value: today.sent.load ? String(today.sent.load.full) : '—', c: 'var(--pf-blue-ink)' },
              { label: 'Delivered', value: String(today.bottlesOut), c: 'var(--pf-green-ink)' },
              { label: 'Empties collected', value: String(today.bottlesBack), c: 'var(--pf-amber-ink)' },
              { label: 'Full still on the van', value: today.sent.load ? String(Math.max(0, today.sent.load.full - today.bottlesOut)) : '—', c: 'var(--pf-ink-2)' },
              { label: 'Counted back', value: today.sent.back ? `${today.sent.back.full} full · ${today.sent.back.empty} empty` : 'not yet', c: 'var(--pf-ink-2)' }
            ].map((t) => (
              <div key={t.label} className="van-today__tile" style={{ borderLeft: `3px solid ${t.c}` }}>
                <div className="van-today__value" style={{ color: t.c }}>{t.value}</div>
                <div className="van-today__label">{t.label}</div>
              </div>
            ))}
          </div>
          {!today.sent.load && null}
        </div>
        <div className="card stack--sm" data-testid="sent-today">
          <div className="kicker">Sent to the office today</div>
          <div className="muted-text">
            {today.sent.load ? `Load · ${today.sent.load.full} full bottle${today.sent.load.full === 1 ? '' : 's'} from ${today.sent.load.branch} at ${new Date(today.sent.load.at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}${today.sent.load.reported ? ' — received' : ' — on its way'}` : 'Load · not counted yet'}
          </div>
          <div className="muted-text">
            {today.sent.back ? `Back · ${today.sent.back.full} full, ${today.sent.back.empty} empty at ${new Date(today.sent.back.at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}${today.sent.back.reported ? ' — received' : ' — on its way'}` : 'Back · not counted yet'}
          </div>
          <div className="muted-text">
            {today.sent.daySentAt ? `Day · ${today.stops} stop${today.stops === 1 ? '' : 's'}, ${today.bottlesOut} out, ${today.bottlesBack} back, ${randText(today.cash + today.card)} taken — sent at ${new Date(today.sent.daySentAt).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}` : `Day · ${today.stops} stop${today.stops === 1 ? '' : 's'} so far — goes to the office when you go off duty`}
          </div>
        </div>
      </div>
      )}
      {sheet === 'return' && (
        <DutySheet mode="return" onCancel={() => setSheet(null)} onDone={(s) => { setSheet(null); setDaySummary(s ?? null); }} />
      )}
      {daySummary && <DaySummaryCard summary={daySummary} onClose={() => setDaySummary(null)} />}

      {/* Completions the phone still holds: waiting for signal, or refused by the server and kept. */}
      <PendingSyncCard kind="driver" />
      {/* L2 (V10.1 §4C): the driver's open jobs across the lists, each with its purpose and next step. */}
      <NextUp />
      <InstallCard />

      {/* Ops v195: an order to fetch from a supplier, when the office has sent one. */}
      {toCollect > 0 && (
        <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12, borderLeft: '3px solid var(--pf-amber-line)' }} data-testid="home-collections">
          <div style={{ flex: '1 1 160px', minWidth: 0 }}>
            <div className="kicker">{toCollect === 1 ? 'Collect from a supplier' : `Collect from ${toCollect} suppliers`}</div>
          </div>
          <button className="btn-outline-action btn" style={{ width: 'auto' }} data-testid="home-collections-open" onClick={() => navigate('/collections')}>Open</button>
        </div>
      )}
      <div className="pair-grid">
      {/* v114: fuel consumption — every fill-up, with the slip, into the office's expenses.
          v132: beside the tutorials; notifications moved to the bar at the top (and their switch to Account). */}
      <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }} data-testid="home-fuel">
        <div style={{ flex: '1 1 160px', minWidth: 0 }}>
          <div className="kicker">Fuel consumption</div>
        </div>
        <button className="btn-outline-action btn" style={{ width: 'auto' }} data-testid="home-fuel-open" onClick={() => navigate('/fuel')}>Record a fill-up</button>
      </div>
      <RecentJobs />
      {/* v97: the tutorials, with the droplet; How it works stays as the one-page reference. */}
      <div className="card row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 12 }} data-testid="home-training">
        <GuideFace look="scene-key-tasks" size={56} />
        <div style={{ flex: '1 1 160px', minWidth: 0 }}>
          <div className="kicker">New to the app?</div>
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" style={{ width: 'auto', minHeight: 48, padding: '0 16px', fontSize: 14 }} data-testid="home-training-open" onClick={() => navigate('/training')}>Tutorials</button>
          <button className="btn-outline-action btn" onClick={() => navigate('/how-it-works')}>How it works</button>
        </div>
      </div>
      </div>

      <div className="tile-grid tile-grid--5">
        {tiles.map((t) => (
          <button key={t.title} className="tile" style={{ borderLeft: `3px solid ${t.accent}` }} onClick={t.go}>
            <div className="tile__title" style={{ color: t.accent }}>{t.title}</div>
            <div className="tile__sub">{t.sub}</div>
            <div className="tile__spacer" />
            {/* L1 (LOG-12): a tile repeats no count the menu shows; only Completed today has its own. */}
            {t.count && <div className="tile__count">{t.count}</div>}
          </button>
        ))}
      </div>

      {exposure && (
        <div className="card">
          <div className="kicker">Bottle account exposure</div>
          <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', marginTop: 12 }}>
            {exposureLines.map((e) => (
              <div key={e.label} style={{ flex: '1 1 120px', padding: '2px 0 2px 13px', borderLeft: `3px solid ${e.c}` }}>
                <div style={{ font: '600 26px Inter', letterSpacing: '-.01em', color: e.c }}>{e.count}</div>
                <div style={{ font: '400 12px/1.4 Inter', color: 'var(--pf-ink-2)', marginTop: 2 }}>{e.label}</div>
              </div>
            ))}
          </div>
          <div className="muted-text" style={{ marginTop: 12 }}>
            {exposure.netOut === 0
              ? 'The bottle account is square across all customers.'
              : exposure.netOut > 0
                ? `${exposure.netOut} bottles net are out with customers.`
                : `${Math.abs(exposure.netOut)} bottles net are owed back to customers.`}
          </div>
        </div>
      )}

      <div className="card" data-testid="home-search">
        <div className="kicker">Customer search</div>
        <input className="input" style={{ marginTop: 10 }} placeholder="Customer, company or address" value={query} onChange={(e) => setQuery(e.target.value)} />
        {results.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 1, marginTop: 12, borderTop: '1px solid var(--pf-border)' }}>
            {results.map((r) => (
              <button
                key={r.id}
                onClick={() => r.rentalOrderId && navigate(`/customer/${r.rentalOrderId}`)}
                disabled={!r.rentalOrderId}
                style={{ textAlign: 'left', background: 'transparent', border: 0, borderBottom: '1px solid var(--pf-hairline)', padding: '12px 2px', minHeight: 52, cursor: 'pointer' }}
              >
                <div style={{ font: '600 14px Inter', color: 'var(--pf-ink)' }}>{r.name}</div>
                <div className="muted-text" style={{ marginTop: 2 }}>{r.address}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
