import type { Area } from './types.js';

export interface LatLng {
  lat: number;
  lng: number;
}

/** Flat-earth approximation good enough for a single metro area (Backend Spec.md kept the
 * prototype's own approximation rather than introducing a haversine dependency). */
export function approxKm(a: LatLng, b: LatLng): number {
  const dLat = (a.lat - b.lat) * 110.57;
  const dLng = (a.lng - b.lng) * 100.2;
  return Math.sqrt(dLat * dLat + dLng * dLng);
}

/**
 * Greedy nearest-neighbour insertion (Backend Spec.md §7): walk the existing
 * route order and insert the new area wherever it minimises added distance.
 * Returns the route_seq the new area should take; existing areas at or past
 * that position shift down by one.
 */
export function nearestNeighbourInsertSeq(depot: LatLng, existing: Area[], newArea: LatLng): number {
  const ordered = existing.slice().sort((a, b) => a.routeSeq - b.routeSeq);
  if (ordered.length === 0) return 1;

  const chain: LatLng[] = [depot, ...ordered];
  let bestIndex = ordered.length; // insert at end by default
  let bestCost = Infinity;

  for (let i = 0; i < chain.length; i++) {
    const from = chain[i];
    const to = i + 1 < chain.length ? chain[i + 1] : null;
    const removed = to ? approxKm(from, to) : 0;
    const added = approxKm(from, newArea) + (to ? approxKm(newArea, to) : 0);
    const cost = added - removed;
    if (cost < bestCost) {
      bestCost = cost;
      bestIndex = i; // insert after chain[i], i.e. before ordered[i] (0-based into `ordered`)
    }
  }

  return ordered[bestIndex] ? ordered[bestIndex].routeSeq : (ordered[ordered.length - 1]?.routeSeq ?? 0) + 1;
}
