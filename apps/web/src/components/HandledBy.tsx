import type { Order } from '@puriflow/shared';

/** v132: the other driver who signed for this order, or null when it is open or this phone's own. */
export function handledByOther(order: Pick<Order, 'doneBy'>, me: string | null | undefined): string | null {
  return order.doneBy && order.doneBy.driverId !== me ? order.doneBy.name || 'another driver' : null;
}

export function HandledByLine({ name }: { name: string }) {
  return <div data-testid="handled-by" style={{ font: '600 12px/1.4 Inter', color: 'var(--pf-muted)' }}>Handled by {name}</div>;
}
