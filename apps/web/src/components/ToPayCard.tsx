import { randText, toPayOf, type Order } from '@puriflow/shared';

/**
 * Release 13 (the owner, 12 November: "when the drivers want to see how much the customer has to pay, there isn't like a
 * dedicated table, or the invoice number and the amount is so small and hidden"): To pay — the invoice and what is left
 * to pay on it, large, on the customer's order and on the delivery itself. From what the office sent with the order;
 * an order sent before that reads the office's own words in its notes (shared/toPay.ts). G6-pay: a priced dispenser with no
 * invoice yet is the order's own To pay, its reference the order's (named Order, not Invoice).
 */
export function ToPayCard({ order, testid = 'to-pay', style }: { order: Pick<Order, 'payment' | 'notes'>; testid?: string; style?: React.CSSProperties }) {
  const p = toPayOf(order);
  if (!p) return null;
  const take = p.state === 'due';
  const tone = take ? 'brand' : 'green';
  const amount = take ? randText(p.due) : p.state === 'account' ? 'On account' : 'Paid';
  return (
    <div className={`balance-card balance-card--${tone}`} data-testid={testid} data-state={p.state} role="group" aria-label="To pay" style={style}>
      <div style={{ font: '600 11px Inter', letterSpacing: '.1em', textTransform: 'uppercase', opacity: 0.8 }}>To pay</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
        <tbody>
          <tr>
            <th scope="row" style={{ font: '500 14px/1.4 Inter', textAlign: 'left', padding: '4px 0', opacity: 0.85 }}>{p.of === 'order' ? 'Order' : 'Invoice'}</th>
            <td data-testid={`${testid}-invoice`} style={{ font: '700 18px/1.3 Inter', textAlign: 'right', padding: '4px 0', letterSpacing: '.02em', overflowWrap: 'anywhere' }}>{p.invoice}</td>
          </tr>
          <tr>
            <th scope="row" style={{ font: '500 14px/1.4 Inter', textAlign: 'left', padding: '4px 0', opacity: 0.85 }}>{take ? 'Amount due' : 'Nothing to take'}</th>
            <td data-testid={`${testid}-amount`} style={{ font: '800 26px/1.2 Inter', textAlign: 'right', padding: '4px 0', fontVariantNumeric: 'tabular-nums' }}>{amount}</td>
          </tr>
        </tbody>
      </table>
      {p.awaitingBank && <div data-testid={`${testid}-bank`} style={{ font: '500 13px/1.45 Inter', marginTop: 6 }}>An EFT is waiting for the bank.</div>}
    </div>
  );
}

/** The list's line for it: the amount to take, bold, on the round and the orders list (nothing when nothing is to take). */
export function ToPayLine({ order, testid = 'to-pay-line' }: { order: Pick<Order, 'payment' | 'notes' | 'status'>; testid?: string }) {
  const p = toPayOf(order);
  if (!p || p.state !== 'due' || order.status === 'completed') return null;
  return (
    <div data-testid={testid} style={{ font: '700 15px/1.3 Inter', color: 'var(--pf-ink)' }}>
      {`To pay ${randText(p.due)}`}<span style={{ font: '500 13px Inter', color: 'var(--pf-ink-2)' }}>{` · ${p.invoice}`}</span>
    </div>
  );
}
