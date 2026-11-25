import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deliveryMonthWords } from '../state/deliveryMonthWords';
import { useHeader } from '../state/chromeStore';
import { useLabel } from '../state/contentLabelsStore';
import { useAppStore } from '../state/appStore';
import { getRound, type RoundArea } from '../api/endpoints';
import { orderDisplayStatus, StatusChip } from '../components/StatusChip';
import { BalanceChip } from '../components/Balance';
import { OfflineNote, WaitingChip } from '../components/OfflineNote';
import { useLiveData } from '../hooks/useLiveData';
import { keepJobsForOffline } from '../state/jobPrefetch';
import { usePendingCompletions } from '../state/offlineQueue';
import { lockedUntil, RescheduledChip } from '../components/Rescheduled';
import { inWorkView, workCounts, workTabOf } from '@puriflow/shared';
import { useWorkView, WorkEmpty, WorkTabs } from '../components/WorkTabs';
import { handledByOther, HandledByLine } from '../components/HandledBy';
import { useAuthStore } from '../state/authStore';
import { ListSearch, listMatches } from '../components/ListSearch';
import { ToPayLine } from '../components/ToPayCard';


export function RunSheetScreen() {
  const me = useAuthStore((st) => st.driver?.id);
  const navigate = useNavigate();
  const runLabel = useLabel('run');
  /* The delivery month (25th–24th), as the office counts it: from 25
     September the round is October's. Worked out when the screen opens,
     so a phone left open over the 25th changes month with the list. */
  const dm = deliveryMonthWords();
  useHeader(runLabel, `${dm.month} monthly round`);
  const navApp = useAppStore((s) => s.navApp);
  const setNavApp = useAppStore((s) => s.setNavApp);

  /* Refreshed on its own — signal back, app back to the front, every
     minute — and, with no signal, the phone's last copy, marked. */
  const round = useLiveData('round', getRound);
  const allAreas: RoundArea[] = round.data?.areas ?? [];
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const waiting = usePendingCompletions((s) => s.pendingOrderIds);
  /* v113 (DRV-07): To do now by default; Coming up and Done a tap away. */
  const view = useWorkView();
  const counts = workCounts(allAreas.flatMap((a) => a.stops.map((s) => s.order)));
  /* v140: while something is typed, the search looks across To do, Coming up and Done, and every area opens. */
  const [q, setQ] = useState('');
  const searching = !!q.trim();
  const areas: RoundArea[] = allAreas
    .map((a) => ({ ...a, stops: a.stops.filter((s) => (searching
      ? listMatches(q, s.customer?.name, s.customer?.address, s.order.reference, a.name)
      : inWorkView(s.order, view.tab, view.period))) }))
    .filter((a) => a.stops.length > 0);

  /* v113 (DRV-08): an area with work to do now opens by itself — on the
     first load, and whenever new work arrives in an area that had none —
     so nobody has to open every area to find a stop. An area the driver
     closed stays closed until something new lands in it. */
  const seenNow = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!round.data) return;
    const next: Record<string, boolean> = {};
    for (const a of round.data.areas) {
      const nowCount = a.stops.filter((s) => workTabOf(s.order) === 'now').length;
      const before = seenNow.current[a.name];
      if (nowCount > 0 && (before === undefined || nowCount > before)) next[a.name] = true;
      seenNow.current[a.name] = nowCount;
    }
    if (Object.keys(next).length) setOpen((prev) => ({ ...prev, ...next }));
    /* Every stop saved on the phone, so any of them opens with no signal. */
    if (!round.asOf) void keepJobsForOffline(round.data.areas.flatMap((a) => a.stops));
  }, [round.data, round.asOf]);

  const total = allAreas.reduce((a, ar) => a + ar.stops.length, 0);
  const done = allAreas.reduce((a, ar) => a + ar.stops.filter((s) => s.order.status === 'completed').length, 0);

  return (
    <div className="screen screen--wide">
      <OfflineNote asOf={round.asOf} what="your round" />
      {round.error && !round.data && (
        <div className="card" data-testid="offline-empty" style={{ border: '1px dashed var(--pf-border-strong)', padding: '20px 16px' }}>
          <div className="muted-text">{round.error}</div>
        </div>
      )}
      <div className="row row--between" style={{ flexWrap: 'wrap', alignItems: 'baseline' }}>
        <div className="muted-text">{done} of {total} rental stops completed · {total - done} remaining</div>
        <div style={{ font: '500 12px Inter', color: 'var(--pf-brand)' }}>{areas.length} areas · nearest first</div>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <span style={{ font: '400 12px Inter', color: 'var(--pf-muted)' }}>Navigate with</span>
        <div className="seg">
          <button className={`seg-btn ${navApp !== 'waze' ? 'active' : ''}`} onClick={() => setNavApp('maps')}>Google Maps</button>
          <button className={`seg-btn ${navApp === 'waze' ? 'active' : ''}`} onClick={() => setNavApp('waze')}>Waze</button>
        </div>
      </div>

      {allAreas.length > 0 && <ListSearch value={q} onChange={setQ} />}
      {!searching && <WorkTabs {...view} counts={counts} />}
      {searching && areas.length === 0 && <div className="muted-text" data-testid="list-search-none">Nothing matches.</div>}
      {!searching && round.data && areas.length === 0 && <WorkEmpty tab={view.tab} period={view.period} />}
      {areas.map((area, idx) => {
        /* Coming up and Done are short lists: their areas show open. */
        const isOpen = searching || view.tab !== 'now' || !!open[area.name];
        const doneCount = area.stops.filter((s) => s.order.status === 'completed').length;
        const notDeliveredCount = area.stops.filter((s) => s.order.status === 'not_delivered').length;
        return (
          <div key={area.name} className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <button
              onClick={() => setOpen((o) => ({ ...o, [area.name]: !o[area.name] }))}
              style={{ width: '100%', textAlign: 'left', background: 'transparent', border: 0, padding: '15px 16px', minHeight: 60, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
                  <span style={{ font: '600 11px Inter', letterSpacing: '.06em', color: 'var(--pf-action-ink)', flexShrink: 0 }}>Area {idx + 1}</span>
                  <div style={{ font: '600 15px Inter', letterSpacing: '.02em', color: 'var(--pf-brand)', textTransform: 'uppercase', minWidth: 0 }}>{area.name}</div>
                </div>
                <div className="muted-text" style={{ marginTop: 3 }}>
                  {area.stops.length} {area.stops.length === 1 ? 'stop' : 'stops'} · {doneCount} completed
                  {notDeliveredCount > 0 && ` · ${notDeliveredCount} not delivered`}
                </div>
              </div>
              <span style={{ font: '500 13px Inter', color: 'var(--pf-muted)', flexShrink: 0 }}>{isOpen ? 'Hide' : 'Show'}</span>
            </button>
            {isOpen && (
              <div style={{ padding: '0 12px 12px', display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill,minmax(268px,1fr))' }}>
                {area.stops.map((s) => {
                  const status = orderDisplayStatus(s.order.status);
                  const item = s.order.items[0];
                  const handledBy = handledByOther(s.order, me);
                  return (
                    <button
                      key={s.order.id}
                      onClick={() => navigate(`/customer/${s.order.id}`)}
                      className={lockedUntil(s.order) ? 'job--locked' : undefined}
                      data-locked={lockedUntil(s.order) ? 'true' : undefined}
                      data-handled={handledBy ? 'true' : undefined}
                      style={{ textAlign: 'left', background: 'var(--pf-surface-2)', border: '1px solid var(--pf-hairline)', borderRadius: 8, padding: '13px 14px', display: 'flex', flexDirection: 'column', gap: 7, cursor: 'pointer', minHeight: 118, ...(handledBy ? { opacity: 0.55 } : {}) }}
                    >
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                        <div style={{ font: '600 15px/1.3 Inter', color: 'var(--pf-ink)' }}>{s.customer.name}</div>
                        <StatusChip status={status} />
                      </div>
                      <div style={{ font: '400 13px/1.45 Inter', color: 'var(--pf-ink-2)' }}>{s.customer.address}</div>
                      {/* v132: Region / Suburb, as the office reads it. */}
                      {handledBy && <HandledByLine name={handledBy} />}
                      {s.customer.place && <div data-testid="stop-place" style={{ font: '600 12px Inter', color: 'var(--pf-blue-ink)', letterSpacing: '.02em', textTransform: 'uppercase' }}>{s.customer.place}</div>}
                      <ToPayLine order={s.order} testid={`stop-to-pay-${s.order.reference}`} />
                      {lockedUntil(s.order) && <RescheduledChip day={lockedUntil(s.order)!} why={s.order.opensWhy} />}
                      {/* v96: why it was not delivered, until the office sends it again. */}
                      {s.order.status === 'not_delivered' && s.order.notDelivered && (
                        <div data-testid="stop-not-delivered" style={{ font: '500 12px/1.4 Inter', color: 'var(--pf-red-ink)' }}>
                          {s.order.notDelivered.label} · with the office
                        </div>
                      )}
                      <div style={{ flex: 1 }} />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                        {/* The order's own line, as the office sent it: size and water. */}
                        <span style={{ font: '500 11px Inter', letterSpacing: '.04em', color: 'var(--pf-muted)' }}>
                          {item ? `${item.qtyOrdered} × ${item.productName}` : ''}
                        </span>
                        {waiting.includes(s.order.id) && s.order.status !== 'completed' && <WaitingChip />}
                        {s.customer.bottleBalance !== 0 && <BalanceChip balance={s.customer.bottleBalance} />}
                        {s.order.dispenserServiceDue && s.order.status !== 'completed' && (
                          <span className="chip chip--service" data-testid="stop-dispenser-service">Dispenser service</span>
                        )}
                        {/* A first delivery places the dispenser too (v85): said on the stop,
                            so it is loaded with the bottles. */}
                        {s.order.status !== 'completed' && s.order.items.filter((i) => /^Dispenser\b/.test(i.productName)).map((i) => (
                          <span key={i.id ?? i.productName} className="chip chip--service" data-testid="stop-dispenser">
                            + {i.qtyOrdered} {i.productName.replace(/^Dispenser\s*·\s*/, '')} dispenser{i.qtyOrdered === 1 ? '' : 's'}
                          </span>
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
