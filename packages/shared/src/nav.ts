/**
 * Destination-query normalisation (Backend Spec.md §7): strip trailing
 * punctuation, take only the segment before any "/" in the area name, drop
 * the area when the address already names it, and append the city.
 */
export function navQuery(address: string, area: string, city = 'Johannesburg'): string {
  const parts: string[] = [];
  const a = (address || '').replace(/[,\s]+$/, '').trim();
  if (a) parts.push(a);
  const ar = (area || '').split('/')[0].replace(/[,\s]+$/, '').trim();
  if (ar && a.toLowerCase().indexOf(ar.toLowerCase()) < 0) parts.push(ar);
  parts.push(city);
  return parts.join(', ');
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

export function googleMapsUrl(address: string, area: string, point?: GeoPoint | null): string {
  const dest = point ? `${point.lat},${point.lng}` : navQuery(address, area);
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}&travelmode=driving`;
}

export function wazeUrl(address: string, area: string, point?: GeoPoint | null): string {
  if (point) {
    return `https://waze.com/ul?ll=${point.lat},${point.lng}&navigate=yes`;
  }
  return `https://waze.com/ul?q=${encodeURIComponent(navQuery(address, area))}&navigate=yes`;
}

export function openStreetMapUrl(point: GeoPoint): string {
  return `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=17/${point.lat}/${point.lng}`;
}
