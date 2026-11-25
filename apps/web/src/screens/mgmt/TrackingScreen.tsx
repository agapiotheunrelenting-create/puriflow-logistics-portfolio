import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useHeader } from '../../state/chromeStore';
import { getAreas, getLiveFleet, listCustomers, type LiveFleetEntry } from '../../api/endpoints';

/* Every 5 s (the office, 30 September: "lower than 15 seconds"): the
   phone sends every 5 s on the move, so the van on the map is typically
   3–8 s behind the road and at worst about 10 s. Not while this screen
   is hidden (another tab, the laptop asleep): it reads again the moment
   it is back. */
const POLL_MS = 5_000;
/* How long a van glides from its last position to the new one. */
const GLIDE_MS = 900;
/* Under this, a new fix is GPS wander, not a move: the van keeps the
   way it was pointing rather than spinning on the spot. */
const TURN_M = 8;

/* The van, seen from above, nose up (north); turned to the way it is
   going. Puriflow navy with the green stripe; headlights at the front. */
const VAN_SVG = `<svg class="van-body" viewBox="0 0 32 52" width="32" height="52" aria-hidden="true">
  <rect x="1" y="11" width="4" height="6" rx="1.5" fill="#0a3553"/>
  <rect x="27" y="11" width="4" height="6" rx="1.5" fill="#0a3553"/>
  <rect x="4" y="2" width="24" height="48" rx="6" fill="#0C4265" stroke="#fff" stroke-width="2"/>
  <rect x="8" y="3.2" width="4" height="2" rx="1" fill="#ffe08a"/>
  <rect x="20" y="3.2" width="4" height="2" rx="1" fill="#ffe08a"/>
  <path d="M7.5 9 Q16 6.5 24.5 9 L23 16 Q16 14.5 9 16 Z" fill="#9fd3f0"/>
  <rect x="8" y="19" width="16" height="27" rx="2.5" fill="#1a5a85"/>
  <rect x="8" y="30" width="16" height="3.2" fill="#84BF3F"/>
  <rect x="9" y="47" width="14" height="1.6" rx=".8" fill="#e05a4a"/>
</svg>`;

/* The way from a to b, in degrees clockwise from north. */
function bearing(a: L.LatLng, b: L.LatLng): number {
  const r = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}

interface VanMarker {
  marker: L.Marker;
  circle: L.Circle | null;
  heading: number;
  glide: number | null;
}
/* A fix older than this is shown as stale: the phone sends at least
   every 30 s while the app is in front. */
const STALE_AFTER_MS = 2 * 60_000;
const fixAge = (iso: string) => Date.now() - new Date(iso).getTime();
function ageWords(iso: string): string {
  const s = Math.max(0, Math.round(fixAge(iso) / 1000));
  /* In seconds under a minute: with a fix every 5 s, "just now" hid whether it was 3 s or 50. */
  if (s < 5) return 'just now';
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return `${h} h ago`;
}

export function MgmtTrackingScreen() {
  useHeader('Management', 'Driver tracking');
  const mapDivRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, VanMarker>>(new Map());
  const [fleet, setFleet] = useState<LiveFleetEntry[]>([]);

  useEffect(() => {
    let cancelled = false;

    /* The map at once, so the vans are on it from the first read; the
       area centres follow when the customer list (the whole book) has
       loaded — before, the map stayed empty until it had. */
    if (!mapDivRef.current) return;
    const map = L.map(mapDivRef.current, { center: [-26.05, 28.01], zoom: 11 });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
    mapRef.current = map;
    setTimeout(() => map.invalidateSize(), 60);

    async function init() {
      const [areasRes, customers] = await Promise.all([getAreas(), listCustomers()]);
      if (cancelled || mapRef.current !== map) return;
      const counts = new Map<string, number>();
      for (const c of customers.customers) counts.set(c.area, (counts.get(c.area) ?? 0) + 1);
      areasRes.areas.forEach((a) => {
        L.circleMarker([a.lat, a.lng], { radius: 9, color: '#1A6A96', weight: 2, fillColor: '#41A0D0', fillOpacity: 0.35 })
          .addTo(map)
          .bindPopup(`${a.name} — ${counts.get(a.name) ?? 0} rental stops (approximate area centre)`);
      });
    }

    init().catch(() => undefined);
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let busy = false;

    /* The van turned to its heading, faded once its fix is stale. */
    const paint = (v: VanMarker, stale: boolean) => {
      const el = v.marker.getElement();
      if (!el) return;
      el.classList.toggle('van-marker--stale', stale);
      const body = el.querySelector<SVGElement>('.van-body');
      if (body) body.style.transform = `rotate(${v.heading}deg)`;
    };
    /* From where it is drawn to the new fix, smoothly, rather than a jump every 5 s. */
    const glide = (v: VanMarker, to: L.LatLng) => {
      if (v.glide) cancelAnimationFrame(v.glide);
      const from = v.marker.getLatLng();
      if (document.visibilityState !== 'visible' || from.equals(to)) {
        v.marker.setLatLng(to);
        v.circle?.setLatLng(to);
        return;
      }
      const start = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - start) / GLIDE_MS);
        const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
        const at = L.latLng(from.lat + (to.lat - from.lat) * e, from.lng + (to.lng - from.lng) * e);
        v.marker.setLatLng(at);
        v.circle?.setLatLng(at);
        v.glide = k < 1 ? requestAnimationFrame(step) : null;
      };
      v.glide = requestAnimationFrame(step);
    };

    async function poll() {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const { fleet: f } = await getLiveFleet();
        if (cancelled) return;
        setFleet(f);
        const map = mapRef.current;
        if (!map) return;
        for (const entry of f) {
          const existing = markersRef.current.get(entry.driverId);
          if (entry.onDuty && entry.lat !== null && entry.lng !== null) {
            const to = L.latLng(entry.lat, entry.lng);
            const stale = !!entry.recordedAt && fixAge(entry.recordedAt) > STALE_AFTER_MS;
            const label = `${entry.driverName}${entry.vehicleRegistration ? ` · ${entry.vehicleRegistration}` : ''}`;
            if (!existing) {
              const marker = L.marker(to, {
                icon: L.divIcon({ className: 'van-marker', html: VAN_SVG, iconSize: [32, 52], iconAnchor: [16, 26] }),
                title: `${entry.driverName} — live position`,
                keyboard: true
              }).addTo(map);
              marker.bindTooltip(entry.driverName.split(' ')[0] ?? entry.driverName, { permanent: true, direction: 'bottom', offset: [0, 22], className: 'van-label' });
              marker.bindPopup(label);
              const circle = entry.accuracyM ? L.circle(to, { radius: entry.accuracyM, color: '#0C4265', weight: 1, fillColor: '#41A0D0', fillOpacity: 0.1, interactive: false }).addTo(map) : null;
              const v: VanMarker = { marker, circle, heading: 0, glide: null };
              markersRef.current.set(entry.driverId, v);
              paint(v, stale);
            } else {
              const from = existing.marker.getLatLng();
              if (map.distance(from, to) >= TURN_M) existing.heading = bearing(from, to);
              if (existing.circle) existing.circle.setRadius(entry.accuracyM ?? 0);
              else if (entry.accuracyM) existing.circle = L.circle(from, { radius: entry.accuracyM, color: '#0C4265', weight: 1, fillColor: '#41A0D0', fillOpacity: 0.1, interactive: false }).addTo(map);
              existing.marker.setPopupContent(label);
              glide(existing, to);
              paint(existing, stale);
            }
          } else if (existing) {
            if (existing.glide) cancelAnimationFrame(existing.glide);
            existing.marker.remove();
            existing.circle?.remove();
            markersRef.current.delete(entry.driverId);
          }
        }
      } catch {
        /* No answer this time (signal, a restart): the next read tries again. */
      } finally {
        busy = false;
      }
    }
    poll();
    const handle = setInterval(poll, POLL_MS);
    const back = () => { if (document.visibilityState === 'visible') void poll(); };
    document.addEventListener('visibilitychange', back);
    return () => {
      cancelled = true;
      clearInterval(handle);
      document.removeEventListener('visibilitychange', back);
      for (const v of markersRef.current.values()) if (v.glide) cancelAnimationFrame(v.glide);
      markersRef.current.clear();
    };
  }, []);

  function recentre() {
    const first = fleet.find((f) => f.onDuty && f.lat !== null);
    if (first && mapRef.current) mapRef.current.setView([first.lat!, first.lng!], 15);
  }

  return (
    <div className="screen screen--grid">
      {/* isolate: the map's own layers (Leaflet stacks them in the hundreds) stay inside
          this card, under the account menu that opens over it. */}
      <div className="card" style={{ padding: 0, overflow: 'hidden', isolation: 'isolate' }}>
        <div ref={mapDivRef} className="map-box" />
        <div className="row row--between" style={{ padding: '10px 14px', flexWrap: 'wrap', borderTop: '1px solid var(--pf-border)' }}>
          <div className="muted-text">A faded van has not reported for 2 minutes.</div>
          {fleet.some((f) => f.onDuty) && (
            <button className="btn-outline-action btn" onClick={recentre}>Recentre on driver</button>
          )}
        </div>
      </div>

      <div className="grid-fill">
        {fleet.map((f) => (
          <div key={f.driverId} className="card card--tight" style={{ borderLeft: '3px solid var(--pf-blue-ink)', display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div className="row row--between" style={{ alignItems: 'flex-start' }}>
              <div style={{ font: '600 15px Inter', color: 'var(--pf-ink)' }}>{f.driverName}</div>
              <span className={`chip ${f.onDuty ? 'chip--completed' : 'chip--pending'}`}>{f.onDuty ? 'On duty' : 'Off duty'}</span>
            </div>
            <div style={{ font: '500 12px Inter', letterSpacing: '.04em', color: 'var(--pf-ink-2)' }}>Vehicle {f.vehicleRegistration ?? 'Not assigned'}</div>
            <div className="muted-text">
              {f.onDuty && f.lat !== null
                ? `${f.lat.toFixed(5)}, ${f.lng!.toFixed(5)} (±${Math.round(f.accuracyM ?? 0)} m)`
                : f.onDuty
                  ? `On duty${f.dutySince ? ` since ${new Date(f.dutySince).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}` : ''} — waiting for the phone's first location fix. The phone must have allowed location and have the app open.`
                  : 'Off duty — no live position until the driver goes on duty'}
            </div>
            {/* How old the fix is. A phone with its screen locked stops
                reporting, so a position that has not moved in minutes is
                a stale one, not a parked van. */}
            {f.onDuty && f.recordedAt && (
              <div className="muted-text" style={fixAge(f.recordedAt) > STALE_AFTER_MS ? { color: 'var(--pf-amber-ink)' } : undefined}>
                {fixAge(f.recordedAt) > STALE_AFTER_MS
                  ? `Last seen ${ageWords(f.recordedAt)} — the phone may be locked or out of signal`
                  : `Updated ${ageWords(f.recordedAt)}`}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
