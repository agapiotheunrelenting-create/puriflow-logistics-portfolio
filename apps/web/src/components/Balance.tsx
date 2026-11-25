import { balanceNumberLabel, balanceShort, balanceText, balanceTone } from '@puriflow/shared';

export function BalanceChip({ balance }: { balance: number }) {
  return <span className={`balance-chip balance-chip--${balanceTone(balance)}`}>{balanceShort(balance)}</span>;
}

export function BalanceCard({ balance, label }: { balance: number; label: string }) {
  return (
    <div className={`balance-card balance-card--${balanceTone(balance)}`}>
      <div style={{ font: '500 11px Inter', letterSpacing: '.1em', textTransform: 'uppercase', opacity: 0.75 }}>{label}</div>
      <div style={{ font: '700 26px Inter', marginTop: 6 }}>{balanceNumberLabel(balance)}</div>
      <div style={{ font: '500 14px/1.4 Inter', marginTop: 4 }}>{balanceText(balance)}</div>
    </div>
  );
}
