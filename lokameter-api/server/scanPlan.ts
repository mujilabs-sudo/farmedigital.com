import { destinationPoint } from './geo.ts';
import { normalizeListing } from '../shared/productSimilarity.ts';
import type { RawCompetitor } from '../shared/types.ts';

export function planGrid(lat: number, lng: number, radius: number, count: number, target: number) {
  // Four inner quadrants, with extra edge samples on wide or saturated searches.
  if (radius < 350 || (radius < 2500 && count < Math.min(30, target))) return [];
  const dense = radius >= 3500 || (radius >= 1200 && count >= target);
  const bearings = dense ? [45, 135, 225, 315, 0, 90, 180, 270] : [45, 135, 225, 315];
  return bearings.map(b => destinationPoint(lat, lng, radius * (b % 90 === 0 ? 0.8 : 0.55), b));
}

export function placeKey(name: string, lat: number, lng: number, href = '') {
  const match = href.match(/!1s([^!?#&]+)/);
  if (match) {
    try { return decodeURIComponent(match[1]); } catch { /* use coordinates */ }
  }
  return [normalizeListing(name), lat.toFixed(5), lng.toFixed(5)].join('|');
}

export function distinctPlaces(items: RawCompetitor[]) {
  const seen = new Map<string, RawCompetitor>();
  for (const item of items) {
    const key = item.id || placeKey(item.name, item.lat, item.lng, item.googleMapsUrl);
    const previous = seen.get(key);
    if (!previous || item.reviewCount > previous.reviewCount) seen.set(key, item);
  }
  return [...seen.values()];
}
