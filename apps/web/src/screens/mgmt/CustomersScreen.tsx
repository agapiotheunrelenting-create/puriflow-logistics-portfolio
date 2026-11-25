import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Customer } from '@puriflow/shared';
import { waterTypeLabel } from '@puriflow/shared';
import { useHeader } from '../../state/chromeStore';
import { listCustomers } from '../../api/endpoints';

export function MgmtCustomersScreen() {
  const navigate = useNavigate();
  useHeader('Management', 'Customer records');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    listCustomers().then((r) => setCustomers(r.customers));
  }, []);

  /* A few hundred cards is too many to scroll through for one name: the
     office finds a customer by name, address, number or email. */
  const q = query.trim().toLowerCase();
  const shown = q
    ? customers.filter((c) => [c.name, c.address, c.phone, c.email].some((v) => (v ?? '').toLowerCase().includes(q)))
    : customers;

  return (
    <div className="screen screen--grid">
      <div className="row" style={{ flexWrap: 'wrap', gap: '8px 14px' }}>
        <input
          className="input"
          style={{ flex: '1 1 260px', maxWidth: 520 }}
          type="search"
          aria-label="Find a customer"
          placeholder="Find a customer: name, address, number or email"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="muted-text" data-testid="customer-count">
          {q ? `${shown.length} of ${customers.length} customers` : `${customers.length} customers`}
        </div>
      </div>
      {q && shown.length === 0 && <div className="muted-text">No customer matches “{query.trim()}”.</div>}
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill,minmax(280px,1fr))' }}>
        {shown.map((c) => (
          <button
            key={c.id}
            onClick={() => navigate(`/mgmt/customers/${c.id}`)}
            style={{ textAlign: 'left', background: 'var(--pf-surface)', border: '1px solid var(--pf-border)', borderRadius: 8, padding: 14, display: 'flex', flexDirection: 'column', gap: 6, cursor: 'pointer', minHeight: 120 }}
          >
            <div style={{ font: '600 15px/1.3 Inter', color: 'var(--pf-ink)' }}>{c.name}</div>
            <div className="muted-text">{c.address}</div>
            <div style={{ flex: 1 }} />
            <div style={{ font: '500 12px Inter', color: 'var(--pf-blue-ink)' }}>{c.phone || 'No number on file'} · {c.email || 'no email on file'}</div>
            {/* The rental's monthly bottles and the water — no size: the record
                does not hold one, and "18.9L" on a customer who orders 330ml
                bottles read as the wrong product (the office, 30 September).
                What they ordered, word for word, is on the record. */}
            <div style={{ font: '500 12px Inter', color: 'var(--pf-ink-2)' }}>
              {Number(c.monthlyQuota) > 0
                ? `${Number(c.monthlyQuota) % 1 ? Number(c.monthlyQuota).toFixed(2) : Number(c.monthlyQuota)} bottles a month · ${waterTypeLabel(c.waterType).replace(' Water', '')}`
                : 'No monthly round'}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
