import { useState } from 'react';
import type { DonePeriod, WorkTab } from '@puriflow/shared';

/**
 * v113 (DRV-07): the three views every job list opens on — To do now (the
 * default, with anything left from earlier days), Coming up (sent early,
 * locked until its day) and Done (today, this week, this month) — so work
 * is never hidden among finished stops, and finished stops are one tap away.
 */
export function useWorkView(initial: WorkTab = 'now') {
  const [tab, setTab] = useState<WorkTab>(initial);
  const [period, setPeriod] = useState<DonePeriod>('today');
  return { tab, setTab, period, setPeriod };
}

export function WorkTabs({ tab, setTab, period, setPeriod, counts, laterLabel = 'Coming up' }: {
  tab: WorkTab;
  setTab: (t: WorkTab) => void;
  period: DonePeriod;
  setPeriod: (p: DonePeriod) => void;
  counts: Record<WorkTab, number>;
  laterLabel?: string;
}) {
  const tabs: { id: WorkTab; label: string }[] = [
    { id: 'now', label: 'To do now' },
    { id: 'later', label: laterLabel },
    { id: 'done', label: 'Done' }
  ];
  return (
    <div className="stack--sm" data-testid="work-tabs">
      <div className="seg seg--full" role="tablist" aria-label="Which jobs">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={`seg-btn ${tab === t.id ? 'active' : ''}`}
            data-testid={`work-tab-${t.id}`} onClick={() => setTab(t.id)}>
            {t.label} <span className="seg-count">{counts[t.id]}</span>
          </button>
        ))}
      </div>
      {tab === 'done' && (
        <div className="seg" role="group" aria-label="Done when">
          {([['today', 'Today'], ['week', 'This week'], ['month', 'This month']] as [DonePeriod, string][]).map(([id, label]) => (
            <button key={id} className={`seg-btn ${period === id ? 'active' : ''}`} aria-pressed={period === id}
              data-testid={`done-${id}`} onClick={() => setPeriod(id)}>{label}</button>
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkEmpty({ tab, period }: { tab: WorkTab; period: DonePeriod }) {
  const words = tab === 'now' ? 'Nothing to do right now. New work appears here — and on the menu — as soon as the office sends it.'
    : tab === 'later' ? 'Nothing sent ahead of its day.'
      : period === 'today' ? 'Nothing completed today yet.' : period === 'week' ? 'Nothing completed this week yet.' : 'Nothing completed this month yet.';
  return (
    <div className="card" data-testid="work-empty" style={{ border: '1px dashed var(--pf-border-strong)', padding: '22px 16px', textAlign: 'center' }}>
      <div className="muted-text">{words}</div>
    </div>
  );
}
