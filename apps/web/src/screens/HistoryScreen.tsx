import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { HistoryEntry } from '@puriflow/shared';
import { useHeader } from '../state/chromeStore';
import { getCustomer, getCustomerHistory } from '../api/endpoints';
import { BalanceChip } from '../components/Balance';

export function HistoryScreen() {
  const { customerId } = useParams<{ customerId: string }>();
  const [name, setName] = useState('');
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  useHeader('History', name);

  useEffect(() => {
    if (!customerId) return;
    getCustomer(customerId).then((r) => setName(r.customer.name));
    getCustomerHistory(customerId).then((r) => setHistory(r.history));
  }, [customerId]);

  return (
    <div className="screen">
      {history.length === 0 && (
        <div className="card" style={{ border: '1px dashed var(--pf-border-strong)', padding: '34px 20px', textAlign: 'center' }}>
          <div style={{ font: '600 15px Inter', color: 'var(--pf-brand)' }}>No previous deliveries recorded</div>
          <div className="muted-text" style={{ marginTop: 6 }}>None yet.</div>
        </div>
      )}
      {history.map((h) => (
        <div key={h.id} className="card card--tight stack--sm">
          <div className="row row--between" style={{ alignItems: 'baseline' }}>
            <div style={{ font: '600 15px Inter', color: 'var(--pf-brand)' }}>{h.title}</div>
            <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)', flexShrink: 0 }}>{new Date(h.date).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
          </div>
          <div style={{ font: '400 13px/1.5 Inter', color: 'var(--pf-ink-2)' }}>{h.detail}</div>
          {h.balance !== null && h.balance !== undefined && (
            <div>
              <BalanceChip balance={h.balance} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
