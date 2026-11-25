import type { OrderStatus } from '@puriflow/shared';

export type DisplayStatus = 'Completed' | 'In progress' | 'Pending' | 'Not delivered';

export function orderDisplayStatus(status: OrderStatus): DisplayStatus {
  if (status === 'completed') return 'Completed';
  if (status === 'in_progress') return 'In progress';
  /* v96: the driver could not deliver it; it is back with the office. */
  if (status === 'not_delivered') return 'Not delivered';
  return 'Pending';
}

const CLASS: Record<DisplayStatus, string> = {
  Completed: 'chip chip--completed',
  'In progress': 'chip chip--inprogress',
  Pending: 'chip chip--pending',
  'Not delivered': 'chip chip--notdelivered'
};

export function StatusChip({ status }: { status: DisplayStatus }) {
  return <span className={CLASS[status]}>{status}</span>;
}
