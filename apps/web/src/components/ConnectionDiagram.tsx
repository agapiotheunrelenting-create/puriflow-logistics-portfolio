import { useId } from 'react';
import { diagramEdgeWords, diagramLayout, type CalloutDiagram } from '@puriflow/shared';

/**
 * V10.1 CO-8 (spec §G5): a system's connections drawn from its pipe runs — a practical diagram, never CAD: each thing a
 * box, each run an arrow with its length and height, a proposed run dashed. Wider than the screen, it scrolls in its own
 * frame (the page never does).
 */
const W = 128, H = 40, GX = 64, GY = 22, PAD = 12;
const short = (s: string, n = 18) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function ConnectionDiagram({ d }: { d: CalloutDiagram }) {
  const L = diagramLayout(d);
  /* Stage C L4: each drawing its own arrow (the pipe step and the review can show the same one on one screen). */
  const arrow = `cc-arrow-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  /* Stage C M-F: room below the last row for a run that goes back (a loop) and its words, as Ops draws it. */
  const back = d.edges.some((e) => L.col[e.to]! <= L.col[e.from]!);
  const x = (n: string) => PAD + L.col[n]! * (W + GX), y = (n: string) => PAD + L.row[n]! * (H + GY);
  const width = PAD * 2 + L.cols * W + (L.cols - 1) * GX, height = PAD * 2 + L.rows * H + (L.rows - 1) * GY + (back ? 30 : 0);
  return (
    <figure className="cc-diagram" data-testid="callout-diagram">
      <figcaption className="cc-sub">{d.system}: connections</figcaption>
      <div className="cc-diagram__frame">
        <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label={`${d.system}: ${d.edges.map((e) => `${e.from} to ${e.to}`).join(', ')}`}>
          <defs><marker id={arrow} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className="cc-diagram__head" /></marker></defs>
          {d.edges.map((e, i) => {
            const x1 = x(e.from) + W, y1 = y(e.from) + H / 2, x2 = x(e.to), y2 = y(e.to) + H / 2;
            const back = x2 <= x1;
            const path = back ? `M${x(e.from) + W / 2},${y(e.from) + H} C${x(e.from) + W / 2},${y1 + H + 28} ${x2 + W / 2},${y2 + H + 28} ${x2 + W / 2},${y(e.to) + H}`
              : `M${x1},${y1} C${x1 + GX / 2},${y1} ${x2 - GX / 2},${y2} ${x2},${y2}`;
            const words = diagramEdgeWords(e);
            return (
              <g key={i} data-testid="callout-diagram-run">
                <path d={path} className={`cc-diagram__run${e.proposed ? ' is-proposed' : ''}`} markerEnd={`url(#${arrow})`} />
                {words && <text x={back ? (x(e.from) + x2 + W) / 2 : (x1 + x2) / 2} y={back ? Math.max(y1, y2) + H / 2 + 26 : (y1 + y2) / 2 - 6} textAnchor="middle" className="cc-diagram__words">{words}</text>}
              </g>
            );
          })}
          {d.nodes.map((n) => (
            <g key={n} data-testid="callout-diagram-node">
              <rect x={x(n)} y={y(n)} width={W} height={H} rx={8} className="cc-diagram__box" />
              <text x={x(n) + W / 2} y={y(n) + H / 2 + 4} textAnchor="middle" className="cc-diagram__name"><title>{n}</title>{short(n)}</text>
            </g>
          ))}
        </svg>
      </div>
    </figure>
  );
}
