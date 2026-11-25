import { useState } from 'react';
import { useHeader } from '../../state/chromeStore';
import { ActionFooter, Button, Card, EmptyState, Field, ListRow, Sheet, StatusChip, StepChecklist, SyncBadge } from '../../components/ui';

/**
 * L1 (V10.1 §6): every shared component in each of its states, light or dark as the device is — the review's evidence
 * that the screens built on them (L2 driver, L3 sign-in, L4 technician, L5 management) start from one design.
 */
export function DesignBoardScreen() {
  useHeader('Management', 'Design board', true);
  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState('');
  return (
    <div className="screen stack" data-testid="design-board" style={{ paddingBottom: 0 }}>
      <Card kicker="Buttons" title="One per job">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button>Complete</Button>
          <Button kind="secondary">Save</Button>
          <Button kind="quiet">Back</Button>
          <Button kind="danger">Report issue</Button>
          <Button disabled>Waiting</Button>
          <Button small kind="secondary">Small</Button>
        </div>
      </Card>
      <Card kicker="States" title="Words and a mark, never colour alone">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <StatusChip tone="done">Delivered</StatusChip>
          <StatusChip tone="progress">On the way</StatusChip>
          <StatusChip tone="waiting">Waiting</StatusChip>
          <StatusChip tone="problem">Refused</StatusChip>
          <StatusChip tone="neutral">Not started</StatusChip>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
          <SyncBadge sync={{ state: 'sent', at: new Date().toISOString() }} />
          <SyncBadge sync={{ state: 'waiting', count: 3 }} />
          <SyncBadge sync={{ state: 'refused', count: 1 }} />
          <SyncBadge sync={{ state: 'offline' }} />
        </div>
      </Card>
      <Card kicker="Lists" title="Today">
        <ListRow title="Mrs N. Dlamini · 14 Oak Ave" meta="2 × 18.9 L bottle exchange · Dainfern" end={<StatusChip tone="waiting">Next</StatusChip>} onClick={() => undefined} />
        <ListRow title="Bryanston Primary" meta="Dispenser return · signature needed" end={<StatusChip tone="progress">On site</StatusChip>} />
        <ListRow title="Fourways Office Park" meta="Custom-branded water · 40 × 500 ml" end={<StatusChip tone="done">Delivered</StatusChip>} />
      </Card>
      <Card kicker="Forms" title="Labels above, errors in words">
        <div className="stack--sm">
          <Field label="Customer name" htmlFor="db-name"><input id="db-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Meter reading" hint="Whole litres" htmlFor="db-meter"><input id="db-meter" inputMode="numeric" /></Field>
          <Field label="Empties collected" error="More empties than were delivered" htmlFor="db-empty"><input id="db-empty" defaultValue="9" /></Field>
        </div>
      </Card>
      <Card kicker="Still required" title="Before Complete">
        <StepChecklist steps={[{ label: 'Delivery photo', done: true }, { label: 'Full and empty counts', done: true }, { label: "Customer's signature", done: false }]} />
      </Card>
      <Card kicker="Empty" title="A short title">
        <EmptyState title="No deliveries today" action={<Button kind="secondary" small>Refresh</Button>} />
      </Card>
      <Card kicker="Sheet" title="From the bottom on a phone">
        <Button kind="secondary" onClick={() => setSheet(true)} data-testid="design-open-sheet">Open a sheet</Button>
      </Card>
      <Sheet open={sheet} title="Report an issue" onClose={() => setSheet(false)}
        foot={<><Button kind="quiet" onClick={() => setSheet(false)}>Cancel</Button><Button onClick={() => setSheet(false)}>Send</Button></>}>
        <Field label="What happened" htmlFor="db-issue"><textarea id="db-issue" /></Field>
      </Sheet>
      <ActionFooter>
        <Button kind="quiet">Back</Button>
        <Button kind="secondary">Save</Button>
        <Button>Complete</Button>
      </ActionFooter>
    </div>
  );
}
