import type { AssessmentResult, RawCompetitor, ReviewChoice } from './types.ts';
import { haversineMeters } from '../server/geo.ts';
import { placeKey } from '../server/scanPlan.ts';
import { normalizeListing } from './productSimilarity.ts';
import { recalculate } from './reviewCandidates.ts';

export function parseMapsPlace(link: string): RawCompetitor {
  const invalid = 'Buka profil tempat di Google Maps lalu salin URL lengkap dari bilah alamat. Tautan pendek atau titik kamera saja tidak cukup.';
  let url: URL;
  try { url = new URL(link.trim()); } catch { throw new Error(invalid); }
  if (url.protocol !== 'https:' || !/^(?:www\.|maps\.)?google\.(?:com|co\.id)$/.test(url.hostname)
    || url.username || url.password || url.port) throw new Error(invalid);
  const profile = url.pathname.match(/^\/maps\/place\/([^/]+)\/.*?data=([^/]+)/);
  if (!profile) throw new Error(invalid);
  let name: string, data: string;
  try {
    name = decodeURIComponent(profile[1].replace(/\+/g, ' ')).trim();
    data = decodeURIComponent(profile[2]);
  } catch { throw new Error(invalid); }
  // @lat,lng is the camera position. Only accept the profile's coordinate pair.
  const points = [...data.matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)(?=!|$)/g)];
  if (!normalizeListing(name) || name.length > 180 || points.length !== 1) throw new Error(invalid);
  const lat = Number(points[0][1]), lng = Number(points[0][2]);
  if (Math.abs(lat)>90 || Math.abs(lng)>180) throw new Error(invalid);
  return { name, lat, lng, id: placeKey(name, lat, lng, data), manualMapsLink: true,
    source: 'manual_maps', googleMapsUrl: url.origin + url.pathname,
    rating: null, reviewCount: 0, priceLevel: null, category: 'Tautan Maps manual', address: '' };
}

export function addMapsPlace(result: AssessmentResult, link: string, choice: 'langsung' | 'serupa') {
  if (!result.review || result.quality.status !== 'ready') throw new Error('Perlu laporan aktif dengan bukti yang cukup.');
  const raw = parseMapsPlace(link);
  const { lat, lng, radiusMeters } = result.location;
  const distance = haversineMeters(lat, lng, raw.lat, raw.lng);
  if (distance > radiusMeters) throw new Error(raw.name + ' di luar radius (' + distance + ' m).');
  const { candidates } = result.review;
  const duplicate = candidates.find(c => samePlace(c.raw, raw));
  if (duplicate) throw new Error(duplicate.raw.name + ' sudah terdaftar. Periksa filter atau klasifikasinya.');
  const choices = new Map<string, ReviewChoice>();
  for (const c of candidates) if (c.choice) choices.set(c.raw.id, c.choice);
  choices.set(raw.id, choice);
  return recalculate({ ...result, review: { ...result.review, candidates: [...candidates,
    { raw, distance, automatic: 'exclude', reason: 'Tautan manual' }] } }, choices);
}

export function samePlace(a: RawCompetitor, b: RawCompetitor) {
  return a.id === b.id || (normalizeListing(a.name) === normalizeListing(b.name)
    && haversineMeters(a.lat, a.lng, b.lat, b.lng) <= 40);
}
