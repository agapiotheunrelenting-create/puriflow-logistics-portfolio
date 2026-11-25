import { companyBlock } from '@puriflow/shared';

/**
 * v113 (DOC-01): the company block on the delivery note and the job card —
 * the spec's five lines, the name in capitals first. Prints as it shows.
 */
export function CompanyBlock({ testId = 'note-company' }: { testId?: string }) {
  const [name, ...rest] = companyBlock();
  return (
    <div data-testid={testId} className="company-block" style={{ font: '400 11.5px/1.5 Inter', color: 'var(--pf-ink-2)' }}>
      <div style={{ font: '700 12px/1.5 Inter', letterSpacing: '.02em', color: 'var(--pf-ink)' }}>{name}</div>
      {rest.map((l) => <div key={l}>{l}</div>)}
    </div>
  );
}
