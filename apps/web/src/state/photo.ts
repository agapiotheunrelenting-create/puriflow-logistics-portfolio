/**
 * A delivery photo, made small enough to send (v105).
 *
 * A phone camera's photo is 3–6 MB; sent as it was, inside the delivery's
 * record, it cost that much mobile data, and a large one went over the
 * server's 5 MB limit — the delivery was then refused at Complete
 * delivery. Here the longest side is brought down to 1600 pixels and the
 * picture saved as a JPEG: about 200–400 KB, and a gate, a bottle count or
 * a label still reads clearly. A picture the phone cannot redraw goes as
 * it was.
 */
const LONGEST = 1600;
const QUALITY = 0.72;

function asDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('unreadable'));
    img.src = src;
  });
}

export async function shrinkPhoto(file: Blob): Promise<string> {
  const original = await asDataUrl(file);
  try {
    const img = await loadImage(original);
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return original;
    const scale = Math.min(1, LONGEST / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const small = canvas.toDataURL('image/jpeg', QUALITY);
    return small.length < original.length ? small : original;
  } catch {
    return original;
  }
}

/** SiteVision Phase 2: a picture's size in pixels (its marks are kept as fractions of it). */
export function imageSize(dataUrl: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? { w: img.naturalWidth, h: img.naturalHeight } : null);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}
