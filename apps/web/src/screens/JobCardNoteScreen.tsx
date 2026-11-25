import { useEffect, useState } from 'react';
import { CompanyBlock } from '../components/CompanyBlock';
import { useNavigate, useParams } from 'react-router-dom';
import type { Customer, DriverCustomer, JobCard, Order } from '@puriflow/shared';
import { DISPENSER_ANSWER_LABEL, JOB_CARD_STATUS_LABEL, NOT_FITTED_REASON_LABEL, materialsByGroup, calloutReport, calloutStatement, dispenserFailed } from '@puriflow/shared';
import { loadJobCard, loadOrderDetail } from '../state/jobCardOfflineQueue';
import { isPlanPart, officeParts, partsWording } from '../components/JobCardParts';

const LABEL: React.CSSProperties = {
  font: '500 10px Inter',
  letterSpacing: '.12em',
  textTransform: 'uppercase',
  color: 'var(--pf-muted)'
};

const SECTION: React.CSSProperties = {
  font: '600 11px Inter',
  letterSpacing: '.1em',
  textTransform: 'uppercase',
  color: '#fff',
  background: 'var(--pf-brand)',
  padding: '6px 10px',
  borderRadius: 4
};

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={LABEL}>{label}</div>
      <div style={{ font: '500 13px/1.45 Inter', color: 'var(--pf-ink)', marginTop: 4, borderBottom: '1px solid var(--pf-border)', paddingBottom: 4, minHeight: 20 }}>
        {value || '—'}
      </div>
    </div>
  );
}

/**
 * The printable job card — the technician's equivalent of the driver's delivery note, and the
 * document a customer or the office actually files. Mirrors the paper form's section order so a
 * printed copy is recognisable next to the old one, minus Priority (dropped by request) and with
 * the service type printed as a single stated value rather than a row of tick boxes, since ops
 * sets it per job.
 */
export function JobCardNoteScreen() {
  const { orderId } = useParams<{ orderId: string }>();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<Customer | DriverCustomer | null>(null);
  const [jobCard, setJobCard] = useState<JobCard | null>(null);

  useEffect(() => {
    if (!orderId) return;
    loadOrderDetail(orderId).then((r) => {
      setOrder(r.order);
      setCustomer(r.customer);
    });
    loadJobCard(orderId).then((r) => setJobCard(r.jobCard));
  }, [orderId]);

  if (!order || !customer || !jobCard) return null;

  const dateOfService = jobCard.checkInAt ?? jobCard.closedAt;
  const timeOf = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '—');

  return (
    <div data-theme="light" style={{ padding: 16, background: 'var(--pf-desk)', minHeight: '100%' }}>
      <div className="row no-print" style={{ marginBottom: 14 }}>
        <button className="btn-ghost btn" onClick={() => navigate(-1)}>‹ Back</button>
        <button className="btn btn-primary" style={{ width: 'auto', minHeight: 44, padding: '0 16px' }} onClick={() => window.print()}>
          Print / save PDF
        </button>
      </div>

      <div className="note-sheet">
        <div className="row row--between" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <img src="/assets/wordmark.png" alt="Puriflow" style={{ height: 34, width: 'auto' }} />
          <div style={{ textAlign: 'right' }}>
            <div style={{ font: '600 13px Inter', letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--pf-brand)' }}>Service job card</div>
            <div style={{ font: '600 16px Inter', color: 'var(--pf-ink)', marginTop: 4 }}>{jobCard.jobCardNo}</div>
            <div style={{ font: '400 12px Inter', color: 'var(--pf-muted)', marginTop: 2 }}>{order.reference}</div>
          </div>
        </div>
        {/* v113 (DOC-01): who the job card is from — the spec's block. */}
        <CompanyBlock testId="jobcard-company" />
        <div style={{ height: 2, background: 'linear-gradient(90deg,#0C4265,#41A0D0 55%,#84BF3F)' }} />

        <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
          <Field label="Job card no." value={jobCard.jobCardNo} />
          <Field label="Date of service" value={dateOfService ? new Date(dateOfService).toLocaleDateString('en-ZA') : '—'} />
          <Field label="Job status" value={JOB_CARD_STATUS_LABEL[jobCard.status]} />
        </div>

        <div>
          <div style={SECTION}>01 · Customer details</div>
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 12 }}>
            <Field label="Company / client name" value={customer.name} />
            <Field label="Site / property area" value={customer.place || customer.area} />
          </div>
          <div style={{ marginTop: 12 }}>
            <Field label="Service address" value={customer.address} />
          </div>
        </div>

        <div>
          <div style={SECTION}>02 · Technician &amp; scheduling</div>
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', marginTop: 12 }}>
            <Field label="Technician name" value={jobCard.technicianName} />
            <Field label="Check-in time" value={timeOf(jobCard.checkInAt)} />
            <Field label="Check-out time" value={timeOf(jobCard.checkOutAt)} />
            <Field label="Total hours" value={jobCard.totalHours !== null ? jobCard.totalHours.toFixed(2) : '—'} />
            <Field label="Vehicle" value={jobCard.vehicleRegistration ?? 'Not applicable'} />
          </div>
        </div>

        <div>
          <div style={SECTION}>03 · Installation / service type</div>
          <div style={{ marginTop: 12 }}>
            <Field label="Type of work" value={order.serviceType ?? order.typeLabel} />
          </div>
        </div>

        {officeParts(order).length > 0 && (
          <div>
            <div style={SECTION}>{partsWording(order.category).title} — as confirmed on site</div>
            <table className="note-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Part</th>
                  <th style={{ textAlign: 'right' }}>Result</th>
                </tr>
              </thead>
              <tbody>
                {officeParts(order).map((p, i) => {
                  const on = (jobCard.partsDone ?? []).includes(p.id);
                  const w = partsWording(order.category);
                  return (
                    <tr key={p.id}>
                      <td style={{ width: 28, color: 'var(--pf-muted)' }}>{i + 1}</td>
                      <td>{p.productName}</td>
                      <td style={{ textAlign: 'right', font: '600 13px Inter', color: on ? 'var(--pf-brand)' : 'var(--pf-muted)' }}>
                        {/* A line of the approved plan that was not needed is "Not used": nothing was left unfitted. */}
                        {isPlanPart(p) ? (on ? 'Fitted' : 'Not used') : on ? w.done : w.notDone}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* V10.1 CO-1: a call-out's report as signed — each step's answers, what was found, what was not tested, the outcome. */}
        {(jobCard.calloutReport || (order.callout && jobCard.calloutRecord)) && (() => {
          /* The report as signed (kept at the close); a card still open shows it as it stands. */
          const r = jobCard.calloutReport ?? calloutReport(order.callout!, jobCard.calloutRecord!);
          return (
            <div data-testid="note-callout">
              <div style={SECTION}>Call-out report · {r.purpose}</div>
              {r.sections.map((s, si) => (
                <table key={si} className="note-table">
                  <thead><tr><th colSpan={2}>{s.title}</th></tr></thead>
                  <tbody>
                    {s.rows.map((row, ri) => (
                      <tr key={ri}>
                        <td style={{ width: '45%' }}>{row.label}</td>
                        <td style={{ font: row.flag ? '600 13px Inter' : undefined, color: row.flag === 'issue' ? 'var(--pf-red-ink)' : row.flag ? 'var(--pf-amber-ink)' : undefined }}>{row.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ))}
              {r.findings.length > 0 && (
                <table className="note-table">
                  <thead><tr><th>Finding</th><th>Seen</th><th>Action</th></tr></thead>
                  <tbody>
                    {r.findings.map((f, i) => (
                      <tr key={i}>
                        <td>{f.type}{f.where ? ` · ${f.where}` : ''}{f.severity ? ` · ${f.severity}` : ''}{f.before === 'yes' ? ' · there before the visit' : ''}</td>
                        <td>{f.observation}</td>
                        <td>{[f.action, f.who ? `(${f.who})` : '', f.quote ? 'needs a quote' : ''].filter(Boolean).join(' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {r.notTested.length > 0 && <Field label="Not tested or not accessible" value={r.notTested.join('; ')} />}
              <div style={{ marginTop: 10 }}><Field label="Outcome" value={[r.outcome.label, r.outcome.reason].filter(Boolean).join(' — ')} /></div>
              {r.outcome.next && <div style={{ marginTop: 10 }}><Field label="Next step for the office" value={r.outcome.next} /></div>}
              <div style={{ font: '400 11px Inter', color: 'var(--pf-muted)', marginTop: 8 }}>Card {r.template} v{r.version}</div>
            </div>
          );
        })()}

        {/* Stage C round 4: a dispenser service's checks as answered — the items the customer's words refer to. */}
        {order.dispenserCheck && (jobCard.dispenserAnswers ?? []).length > 0 && (
          <div data-testid="note-dispenser-checks">
            <div style={SECTION}>Dispenser checks · {order.dispenserCheck.item}</div>
            <table className="note-table">
              <tbody>
                {order.dispenserCheck.checks.map((c, i) => {
                  const a = (jobCard.dispenserAnswers ?? []).find((x) => x.key === c.key);
                  return (
                    <tr key={i}>
                      <td style={{ width: '45%' }}>{c.label}</td>
                      <td style={{ font: a?.answer === 'fail' ? '600 13px Inter' : undefined, color: a?.answer === 'fail' ? 'var(--pf-red-ink)' : undefined }}>
                        {a ? `${DISPENSER_ANSWER_LABEL[a.answer]}${a.note ? ` — ${a.note}` : ''}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div>
          <div style={SECTION}>{jobCard.materials.some((m) => m.group) ? '04 · Materials and parts' : '04 · Materials, parts & items used'}</div>
          <table className="note-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Description of work / item</th>
                <th>Part / model no.</th>
                <th style={{ textAlign: 'right' }}>Qty</th>
              </tr>
            </thead>
            <tbody>
              {jobCard.materials.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ color: 'var(--pf-muted)' }}>None recorded</td>
                </tr>
              )}
              {/* V10.1 CO-8 (§I): under their groups; a card from before CO-8 (no line has a group) reads as it did. */}
              {(jobCard.materials.some((m) => m.group) ? materialsByGroup(jobCard.materials) : [{ group: null, label: '', lines: jobCard.materials.map((line, index) => ({ line, index })) }])
                .flatMap((g, gi, all) => [
                  ...(g.label ? [(
                    <tr key={`g-${g.group ?? 'used'}`} data-testid="note-material-group">
                      <td colSpan={4} style={{ font: '600 12px Inter', letterSpacing: '.04em', color: 'var(--pf-brand)', background: 'var(--pf-surface-2, #F5FAFD)' }}>{g.label}</td>
                    </tr>
                  )] : []),
                  ...g.lines.map(({ line: m, index: i }, li) => (
                    <tr key={i}>
                      <td style={{ width: 28, color: 'var(--pf-muted)' }}>{all.slice(0, gi).reduce((n, x) => n + x.lines.length, 0) + li + 1}</td>
                      <td>{m.description}{m.group === 'not-fitted' && m.reason ? ` · ${NOT_FITTED_REASON_LABEL[m.reason]}` : ''}</td>
                      <td>{m.partModel || '—'}</td>
                      <td style={{ textAlign: 'right', font: '600 14px Inter', color: 'var(--pf-brand)' }}>{m.qty}{m.unit && m.group ? ` ${m.unit}` : ''}</td>
                    </tr>
                  ))
                ])}
            </tbody>
          </table>
        </div>

        <div>
          <div style={SECTION}>05 · Job description &amp; technician notes</div>
          <div style={{ font: '400 13px/1.6 Inter', color: 'var(--pf-ink)', marginTop: 10, minHeight: 48, borderBottom: '1px solid var(--pf-border)', paddingBottom: 8 }}>
            {jobCard.jobNotes || 'None recorded'}
          </div>
        </div>

        <div>
          <div style={SECTION}>06 · Authorisation &amp; signatures</div>
          <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 14 }}>
            <div>
              <div data-sig="" role="img" aria-label="Customer signature" style={{ width: '100%', height: 88, backgroundImage: `url("${jobCard.customerSignature ?? ''}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left bottom' }} />
              <div style={{ borderTop: '1px solid var(--pf-ink)', paddingTop: 6, font: '500 12px Inter', color: 'var(--pf-ink)' }}>
                {jobCard.signeeName || '—'} — customer
              </div>
              {/* V10.1 CO-1 (§J3): a call-out's customer signs that visit's words, never "work completed". */}
              <div style={{ font: '400 11px Inter', color: 'var(--pf-muted)', marginTop: 2 }}>{jobCard.calloutReport?.statement ?? (order.callout ? calloutStatement(order.callout.purpose, jobCard.calloutRecord, order.callout) : order.category === 'callout' ? calloutStatement('inspection')
                /* A dispenser service: the hand-back words the customer signed on the phone (Stage C round 3). */
                : order.dispenserCheck ? (dispenserFailed(order.dispenserCheck, jobCard.dispenserAnswers).length ? order.dispenserCheck.statements.fail : order.dispenserCheck.statements.pass)
                : 'I confirm the work was completed satisfactorily.')}</div>
            </div>
            <div>
              <div data-sig="" role="img" aria-label="Technician signature" style={{ width: '100%', height: 88, backgroundImage: `url("${jobCard.technicianSignature ?? ''}")`, backgroundRepeat: 'no-repeat', backgroundSize: 'contain', backgroundPosition: 'left bottom' }} />
              <div style={{ borderTop: '1px solid var(--pf-ink)', paddingTop: 6, font: '500 12px Inter', color: 'var(--pf-ink)' }}>
                {jobCard.technicianName} — technician
              </div>
              <div style={{ font: '400 11px Inter', color: 'var(--pf-muted)', marginTop: 2 }}>
                {jobCard.closedAt ? `Closed ${new Date(jobCard.closedAt).toLocaleString('en-ZA')}` : 'Technician confirms work completed'}
              </div>
            </div>
          </div>
        </div>

        <div className="row row--between" style={{ borderTop: '1px solid var(--pf-border)', paddingTop: 16, flexWrap: 'wrap' }}>
          <img src="/assets/attributes.png" alt="Purified, remineralised, ozonated" style={{ height: 44, width: 'auto' }} />
          <img src="/assets/slogan.png" alt="Drink well, live well" style={{ height: 13, width: 'auto' }} />
        </div>
        <div style={{ font: '400 11px/1.5 Inter', color: 'var(--pf-muted)' }}>
          Signed electronically on the technician's device. This job card is the service record for the work above.
        </div>
      </div>
    </div>
  );
}
