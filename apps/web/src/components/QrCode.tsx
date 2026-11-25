import { useEffect, useState } from 'react';

/**
 * A QR code of `text`, drawn as one SVG path (dark modules on white, with
 * the quiet zone scanners need). The encoder is loaded only when a QR code
 * is shown, so it adds nothing to the app a driver opens every day.
 */
export function QrCode({ text, size = 176, label }: { text: string; size?: number; label: string }) {
  const [shape, setShape] = useState<{ n: number; d: string } | null>(null);
  useEffect(() => {
    let live = true;
    import('qrcode-generator').then(({ default: qrcode }) => {
      const qr = qrcode(0, 'M');
      qr.addData(text);
      qr.make();
      const n = qr.getModuleCount();
      let d = '';
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 4} ${r + 4}h1v1h-1z`;
      if (live) setShape({ n: n + 8, d });
    }).catch(() => undefined);
    return () => { live = false; };
  }, [text]);
  if (!shape) return <div style={{ width: size, height: size, borderRadius: 8, background: 'var(--pf-inset)' }} aria-hidden />;
  return (
    <svg
      data-testid="install-qr"
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${shape.n} ${shape.n}`}
      shapeRendering="crispEdges"
      style={{ display: 'block', borderRadius: 8, background: '#fff' }}
    >
      <rect width={shape.n} height={shape.n} fill="#fff" />
      <path d={shape.d} fill="#0b1f33" />
    </svg>
  );
}
