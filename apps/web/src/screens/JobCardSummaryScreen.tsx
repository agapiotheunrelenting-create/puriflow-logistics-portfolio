import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { Customer, DriverCustomer, JobCard, Order, TechnicianCategory } from '@puriflow/shared';
import { NOT_FITTED_REASON_LABEL, TECHNICIAN_PATH, materialsByGroup, TECHNICIAN_SUMMARY_LABEL, TECHNICIAN_SUMMARY_LIST_LABEL } from '@puriflow/shared';
import { useHeader } from '../state/chromeStore';
import { emailJobCardProgress, type EmailTarget } from '../api/endpoints';
import { NoteEmailCard } from '../components/NoteEmailCard';
import { loadJobCard, loadOrderDetail } from '../state/jobCardOfflineQueue';
import { JobCardPartsChecklist } from '../components/JobCardParts';

export function JobCardSummaryScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();

  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  const [jobCard, setJobCard] = useState<JobCard | null>(null);
  const [emailTo, setEmailTo] = useState<EmailTarget | undefined>(undefined);

  const category = (order?.category ?? 'filter_service') as TechnicianCategory;
  // Stays neutral until the order is loaded — otherwise an installation briefly announces itself
  // as a service summary while the fetch is in flight.
  useHeader(order ? TECHNICIAN_SUMMARY_LABEL[category] : 'Job card', customer?.name ?? '');

  useEffect(() => {
    if (!orderId) return;
    loadOrderDetail(orderId).then((r) => {
      setOrder(r.order);
      setCustomer(r.customer);
      setEmailTo(r.emailTo);
    });
    loadJobCard(orderId).then((r) => setJobCard(r.jobCard));
  }, [orderId]);

  /* v134: while the closed job card is going to the customer by itself. */
  const recheckEmail = useCallback(async () => {
    if (!orderId) return;
    const [d, j] = await Promise.all([loadOrderDetail(orderId), loadJobCard(orderId)]);
    setEmailTo(d.emailTo);
    setJobCard(j.jobCard);
  }, [orderId]);

  if (!order || !customer || !jobCard) return <div className="screen" />;

  const backPath = TECHNICIAN_PATH[category] ?? '/technician/filter-service';
  const backLabel = TECHNICIAN_SUMMARY_LIST_LABEL[category];

  const recFields = [
    { label: 'Job card no.', value: jobCard.jobCardNo },
    { label: 'Job type', value: order.serviceType ?? order.typeLabel },
    { label: 'Technician', value: jobCard.technicianName },
    { label: 'Vehicle', value: jobCard.vehicleRegistration ?? 'Not applicable' },
    { label: 'Checked in', value: jobCard.checkInAt ? new Date(jobCard.checkInAt).toLocaleString('en-ZA') : '—' },
    { label: 'Checked out', value: jobCard.checkOutAt ? new Date(jobCard.checkOutAt).toLocaleString('en-ZA') : '—' },
    { label: 'Total hours', value: jobCard.totalHours !== null ? String(jobCard.totalHours) : '—' },
    { label: 'Notes', value: jobCard.jobNotes || 'None' }
  ];

  return (
    <div className="screen">
      <div className="card" style={{ borderLeft: '3px solid var(--pf-green)' }}>
        <div className="row row--between" style={{ alignItems: 'flex-start' }}>
          <div>
            <div style={{ font: '500 10px Inter', letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--pf-muted)' }}>{order.reference}</div>
            <div style={{ font: '600 18px/1.3 Inter', color: 'var(--pf-ink)', marginTop: 5 }}>{customer.name}</div>
          </div>
          <span className="chip chip--completed">Completed</span>
        </div>
        <div style={{ font: '400 13px/1.45 Inter', color: 'var(--pf-ink-2)', marginTop: 8 }}>{customer.address}</div>
        <div className="muted-text" style={{ marginTop: 10 }}>This record is locked. It cannot be edited on this device.</div>
      </div>

      <div className="card stack--sm">
        {recFields.map((f) => (
          <div key={f.label} className="row row--between" style={{ alignItems: 'baseline', borderBottom: '1px solid var(--pf-hairline)', paddingBottom: 9 }}>
            <div style={{ font: '500 12px Inter', letterSpacing: '.04em', color: 'var(--pf-muted)', flexShrink: 0 }}>{f.label}</div>
            <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)', textAlign: 'right' }}>{f.value}</div>
          </div>
        ))}
      </div>

      <JobCardPartsChecklist order={order} partsDone={jobCard.partsDone ?? []} readOnly />

      {jobCard.materials.length > 0 && (
        <div className="card stack--sm">
          <div className="kicker">{jobCard.materials.some((m) => m.group) ? 'Materials and parts' : 'Materials, parts & items used'}</div>
          {/* V10.1 CO-8 (§I): under their groups; a card from before CO-8 (no line has a group) reads as it did. */}
          {(jobCard.materials.some((m) => m.group) ? materialsByGroup(jobCard.materials) : [{ group: null, label: '', lines: jobCard.materials.map((line, index) => ({ line, index })) }]).map((g) => (
            <div key={g.group ?? 'used'} className="stack--sm" data-testid="summary-material-group">
              {g.label && <div style={{ font: '600 12px Inter', letterSpacing: '.04em', color: 'var(--pf-muted)', marginTop: 4 }}>{g.label}</div>}
              {g.lines.map(({ line: m, index: i }) => (
                <div key={i} className="row row--between" style={{ borderTop: '1px solid var(--pf-hairline)', paddingTop: 9 }}>
                  <div style={{ font: '500 14px Inter', color: 'var(--pf-ink)' }}>{m.description}{m.partModel ? ` (${m.partModel})` : ''}{m.group === 'not-fitted' && m.reason ? ` · ${NOT_FITTED_REASON_LABEL[m.reason]}` : ''}</div>
                  <div style={{ font: '600 14px Inter', color: 'var(--pf-brand)' }}>× {m.qty}{m.unit && m.group ? ` ${m.unit}` : ''}</div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
        <div>
          <div className="kicker">Customer signature</div>
          <div role="img" aria-label="Customer signature" style={{ width: '100%', height: 96, marginTop: 6, backgroundImage: `url("${jobCard.customerSignature}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left center' }} />
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink)', borderTop: '1px solid var(--pf-border)', paddingTop: 6 }}>{jobCard.signeeName}</div>
        </div>
        <div>
          <div className="kicker">Technician signature</div>
          <div role="img" aria-label="Technician signature" style={{ width: '100%', height: 96, marginTop: 6, backgroundImage: `url("${jobCard.technicianSignature}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left center' }} />
          <div style={{ font: '500 13px Inter', color: 'var(--pf-ink)', borderTop: '1px solid var(--pf-border)', paddingTop: 6 }}>{jobCard.technicianName}</div>
        </div>
      </div>

      <NoteEmailCard
        key={jobCard.id}
        title="Job card"
        openLabel="Open job card"
        onOpen={() => navigate(`/jobcard-note/${order.id}`)}
        noun="job card"
        emailLabel="Email job card to customer"
        customerName={customer.name}
        target={emailTo}
        alreadySentTo={jobCard.progressEmailSentTo}
        send={(to) => emailJobCardProgress(order.id, to)}
        onRecheck={recheckEmail}
      />

      <button className="btn btn-secondary" onClick={() => navigate(backPath)}>{backLabel}</button>
    </div>
  );
}
