import { Fragment, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useHeader } from '../state/chromeStore';
import { getSop, listSops, markSopRead, type SopListed, type SopText } from '../api/endpoints';

/**
 * Ops v192.12 (the owner, 2 November: "SOPs should be available for different departments … drivers see their own
 * SOP"). The SOPs approved in Puriflow Ops for this login's work, read here as written there: a driver reads the
 * drivers' SOP and the one for everyone, a technician the technicians', and so on. Read only; the office changes them.
 * Ops v217.6 (W68): each version asks once for "Read and understood" (kept in Ops); a new version asks again. Nothing
 * is blocked by it.
 */

/* The written text as blocks, the same rules as in Ops (PuriflowOps.jsx sopBlocks): headings (## ###), paragraphs,
   lists (- and 1.) with indented sub-points, a rule box (>), a table (| |), **bold**. */
type Block =
  | { k: 'h'; level: number; text: string }
  | { k: 'rule'; text: string }
  | { k: 'table'; head: string[]; rows: string[][] }
  | { k: 'ul' | 'ol'; items: { text: string; sub: string[] }[] }
  | { k: 'p'; text: string };
const LINE = /^(\s*)(-|\d+\.)\s+(.*)$/;
export function sopBlocks(text: string): Block[] {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out: Block[] = [];
  const isTable = (l: string) => /^\s*\|.*\|\s*$/.test(l);
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m = /^(#{2,4})\s+(.*)$/.exec(l);
    if (m) { out.push({ k: 'h', level: m[1].length, text: m[2].trim() }); i++; continue; }
    if (/^>/.test(l)) {
      const buf: string[] = [];
      while (i < lines.length && /^>/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, '')); i++; }
      out.push({ k: 'rule', text: buf.join(' ').trim() }); continue;
    }
    if (isTable(l)) {
      const rows: string[][] = [];
      while (i < lines.length && isTable(lines[i])) {
        const cells = lines[i].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      out.push({ k: 'table', head: rows[0] || [], rows: rows.slice(1) }); continue;
    }
    m = LINE.exec(l);
    if (m && !m[1].length) {
      const ordered = m[2] !== '-';
      const items: { text: string; sub: string[] }[] = [];
      while (i < lines.length) {
        const x = LINE.exec(lines[i]);
        if (x && !x[1].length && (x[2] !== '-') === ordered) { items.push({ text: x[3], sub: [] }); i++; continue; }
        if (x && x[1].length && items.length) { items[items.length - 1].sub.push(x[3]); i++; continue; }
        if (!lines[i].trim()) {
          let j = i; while (j < lines.length && !lines[j].trim()) j++;
          const y = LINE.exec(lines[j] || '');
          if (y && (y[1].length ? items.length : (y[2] !== '-') === ordered)) { i = j; continue; }
          break;
        }
        if (/^\s{2,}\S/.test(lines[i]) && items.length) { items[items.length - 1].text += ` ${lines[i].trim()}`; i++; continue; }
        break;
      }
      out.push({ k: ordered ? 'ol' : 'ul', items }); continue;
    }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^#{2,4}\s/.test(lines[i]) && !/^>/.test(lines[i]) && !isTable(lines[i])
      && !(LINE.test(lines[i]) && !/^\s/.test(lines[i]))) { buf.push(lines[i].trim()); i++; }
    out.push({ k: 'p', text: buf.join(' ') });
  }
  return out;
}
const inline = (s: string) => String(s || '').split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
  .map((p, i) => (/^\*\*[^*]+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : <Fragment key={i}>{p}</Fragment>));
const when = (at: string | null) =>
  (at ? new Date(at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg' }) : '');

function SopBody({ text }: { text: string }) {
  const blocks = useMemo(() => sopBlocks(text), [text]);
  const para = { font: '400 15px/1.6 Inter', color: 'var(--pf-ink)', margin: 0 } as const;
  return (
    <div className="stack--sm" data-testid="sop-text" style={{ gap: 12 }}>
      {blocks.map((b, n) => {
        if (b.k === 'h') return b.level === 2
          ? <h3 key={n} style={{ font: '700 17px Inter', color: 'var(--pf-ink)', margin: '10px 0 0' }}>{inline(b.text)}</h3>
          : <h4 key={n} style={{ font: '650 15px Inter', color: 'var(--pf-ink)', margin: '4px 0 0' }}>{inline(b.text)}</h4>;
        if (b.k === 'rule') return (
          <div key={n} data-testid="sop-rule" style={{ ...para, fontWeight: 650, padding: '12px 14px', borderRadius: 8, background: 'var(--pf-amber-bg)',
            border: '1px solid var(--pf-amber-line)', borderLeft: '4px solid var(--pf-amber-ink)' }}>
            {inline(b.text)}
          </div>);
        if (b.k === 'table') return (
          <div key={n} style={{ overflowX: 'auto', border: '1px solid var(--pf-hairline)', borderRadius: 8 }}>
            <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 480, font: '400 13.5px/1.5 Inter' }}>
              <thead><tr>{b.head.map((h, j) => <th key={j} style={{ textAlign: 'left', padding: '8px 10px', background: 'var(--pf-neutral-bg)',
                color: 'var(--pf-ink)', fontWeight: 650, borderBottom: '1px solid var(--pf-hairline)', verticalAlign: 'bottom' }}>{inline(h)}</th>)}</tr></thead>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} style={{ padding: '8px 10px', verticalAlign: 'top', color: 'var(--pf-ink)',
                borderTop: j ? '1px solid var(--pf-hairline)' : 0 }}>{inline(c)}</td>)}</tr>)}</tbody>
            </table>
          </div>);
        if (b.k === 'ul' || b.k === 'ol') {
          const L = b.k;
          return (
            <L key={n} style={{ margin: 0, paddingLeft: 22, display: 'grid', gap: 6 }}>
              {b.items.map((it, j) => (
                <li key={j} style={para}>{inline(it.text)}
                  {it.sub.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 20, display: 'grid', gap: 4 }}>
                    {it.sub.map((s, k) => <li key={k} style={para}>{inline(s)}</li>)}</ul>}
                </li>))}
            </L>);
        }
        return <p key={n} style={para}>{inline((b as { text: string }).text)}</p>;
      })}
    </div>
  );
}

export function SopsScreen() {
  const navigate = useNavigate();
  const { slug } = useParams();
  const [list, setList] = useState<SopListed[] | null>(null);
  const [sop, setSop] = useState<SopText | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState('');
  useHeader(slug ? 'SOPs' : 'Account', slug ? (sop?.code ?? 'SOP') : 'SOPs');
  const confirm = async () => {
    if (!sop || busy) return;
    setBusy(true); setReadError('');
    try { const r = await markSopRead(sop.slug, sop.version); setSop({ ...sop, read: r.read, toRead: false }); }
    catch (e) { setReadError(e instanceof Error ? e.message : 'Could not save it. Try again.'); }
    setBusy(false);
  };

  useEffect(() => {
    let alive = true;
    setError('');
    if (slug) {
      setSop(null);
      getSop(slug).then((r) => { if (alive) setSop(r.sop); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Could not open it.'); });
    } else {
      listSops().then((r) => { if (alive) setList(r.sops); }).catch((e) => { if (alive) setError(e instanceof Error ? e.message : 'Could not load the SOPs.'); });
    }
    return () => { alive = false; };
  }, [slug]);

  if (error) return <div className="screen stack"><div className="card" role="alert" style={{ padding: '12px 14px', font: '500 13px Inter' }}>{error}</div></div>;

  if (slug) {
    if (!sop) return <div className="screen stack"><div className="muted-text">Loading…</div></div>;
    return (
      <div className="screen screen--wide stack" data-testid="sop-reader">
        <div>
          <div className="kicker">{sop.code}</div>
          <div style={{ font: '700 19px/1.3 Inter', color: 'var(--pf-ink)' }}>{sop.title}</div>
          <div className="muted-text" data-testid="sop-approved" style={{ marginTop: 4 }}>
            Version {sop.version}{sop.approvedBy ? ` · approved by ${sop.approvedBy}` : ''}{sop.approvedAt ? `, ${when(sop.approvedAt)}` : ''}
          </div>
        </div>
        <SopBody text={sop.body} />
        {sop.read && (
          <div className="muted-text" data-testid="sop-read-done">Read and understood · {when(sop.read.at)}</div>
        )}
        {!sop.read && sop.toRead && (
          <div className="stack--sm" style={{ gap: 8 }}>
            {sop.readBefore ? <div className="muted-text">A new version since you read version {sop.readBefore}.</div> : null}
            <button className="btn btn-primary" data-testid="sop-read" disabled={busy} onClick={confirm} style={{ width: '100%' }}>
              {busy ? 'Saving…' : 'Read and understood'}
            </button>
            {readError && <div role="alert" style={{ font: '500 13px Inter', color: 'var(--pf-red-ink, #b42318)' }}>{readError}</div>}
          </div>
        )}
      </div>
    );
  }

  if (!list) return <div className="screen stack"><div className="muted-text">Loading…</div></div>;
  return (
    <div className="screen stack" data-testid="sop-list">
      {list.length === 0 && <div className="card" style={{ padding: 16, font: '600 14px Inter' }}>No SOPs yet</div>}
      {list.map((s) => (
        <button key={s.slug} className="card" data-testid="sop-item" data-slug={s.slug} onClick={() => navigate(`/sops/${s.slug}`)}
          style={{ textAlign: 'left', padding: '14px 16px', cursor: 'pointer', display: 'grid', gap: 2 }}>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="kicker">{s.code}</span>
            {s.toRead && <span className="chip chip--pending" data-testid="sop-to-read">To read</span>}
          </span>
          <span style={{ font: '600 15px/1.35 Inter', color: 'var(--pf-ink)' }}>{s.title}</span>
        </button>
      ))}
    </div>
  );
}
