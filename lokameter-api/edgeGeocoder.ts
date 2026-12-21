import type { GeocodeSuggestion } from './shared/types.ts';

const USER_AGENT = 'LokaMeter-UMKM-Indonesia/1.0 (edge-geocoder)';
const ARCGIS_FIND_URL =
  'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates';
const ARCGIS_REVERSE_URL =
  'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode';

function isInsideIndonesia(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -11.5 &&
    lat <= 6.5 &&
    lng >= 94.5 &&
    lng <= 141.5
  );
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'id,en;q=0.8',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function parseCoordsFromGoogleUrl(rawUrl: string): { lat: number; lng: number; placeName?: string } | null {
  const placeMatch = rawUrl.match(/\/maps\/place\/([^/@?]+)/i);
  const placeName = placeMatch
    ? decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim()
    : undefined;

  const pinMatch = rawUrl.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{2,3}\.\d+)/);
  if (pinMatch) {
    const lat = Number(parseFloat(pinMatch[1]).toFixed(6));
    const lng = Number(parseFloat(pinMatch[2]).toFixed(6));
    if (isInsideIndonesia(lat, lng)) return { lat, lng, placeName };
  }

  const atMatch = rawUrl.match(/@(-?\d{1,2}\.\d+),(-?\d{2,3}\.\d+)/);
  if (atMatch) {
    const lat = Number(parseFloat(atMatch[1]).toFixed(6));
    const lng = Number(parseFloat(atMatch[2]).toFixed(6));
    if (isInsideIndonesia(lat, lng)) return { lat, lng, placeName };
  }

  const qMatch = rawUrl.match(/[?&](?:q|query|ll)=(-?\d{1,2}\.\d+)(?:%2C|,)(-?\d{2,3}\.\d+)/i);
  if (qMatch) {
    const lat = Number(parseFloat(qMatch[1]).toFixed(6));
    const lng = Number(parseFloat(qMatch[2]).toFixed(6));
    if (isInsideIndonesia(lat, lng)) return { lat, lng, placeName };
  }

  return null;
}

async function resolveGoogleMapsShareUrlEdge(rawUrl: string): Promise<GeocodeSuggestion | null> {
  const direct = parseCoordsFromGoogleUrl(rawUrl);
  if (direct) {
    const label = direct.placeName || (await reverseGeocodeIndonesiaEdge(direct.lat, direct.lng));
    return {
      displayName: label,
      shortName: label.split(',')[0].trim() || label,
      lat: direct.lat,
      lng: direct.lng,
      type: 'Pin Google Maps',
      source: 'google_maps',
    };
  }

  // Follow shortlink redirect (e.g., maps.app.goo.gl)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(rawUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LokaMeter/1.0)' },
      });
      const finalUrl = res.url || rawUrl;
      const fromFinal = parseCoordsFromGoogleUrl(finalUrl);
      if (fromFinal) {
        const label = fromFinal.placeName || (await reverseGeocodeIndonesiaEdge(fromFinal.lat, fromFinal.lng));
        return {
          displayName: label,
          shortName: label.split(',')[0].trim() || label,
          lat: fromFinal.lat,
          lng: fromFinal.lng,
          type: 'Pin Google Maps',
          source: 'google_maps',
        };
      }
      // Fallback: inspect redirected HTML meta/canonical URL
      const html = (await res.text()).slice(0, 24000);
      const fromHtml = parseCoordsFromGoogleUrl(html);
      if (fromHtml) {
        const label = fromHtml.placeName || (await reverseGeocodeIndonesiaEdge(fromHtml.lat, fromHtml.lng));
        return {
          displayName: label,
          shortName: label.split(',')[0].trim() || label,
          lat: fromHtml.lat,
          lng: fromHtml.lng,
          type: 'Pin Google Maps',
          source: 'google_maps',
        };
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Ignore
  }
  return null;
}

async function searchArcGisIndonesia(query: string, limit = 6): Promise<GeocodeSuggestion[]> {
  try {
    const url = new URL(ARCGIS_FIND_URL);
    url.searchParams.set('SingleLine', query);
    url.searchParams.set('countryCode', 'IDN');
    url.searchParams.set('maxLocations', String(limit));
    url.searchParams.set('outFields', 'Match_addr,PlaceName,Type,City,Subregion,Region');
    url.searchParams.set('langCode', 'ID');
    url.searchParams.set('f', 'pjson');

    const data = await fetchJsonWithTimeout<{
      candidates?: Array<{
        address?: string;
        score?: number;
        location?: { x: number; y: number };
        attributes?: { Match_addr?: string; PlaceName?: string; Type?: string };
      }>;
    }>(url.toString(), 5000);

    if (!Array.isArray(data.candidates) || data.candidates.length === 0) return [];
    const out: GeocodeSuggestion[] = [];
    const seen = new Set<string>();
    for (const c of data.candidates) {
      const lat = c.location?.y;
      const lng = c.location?.x;
      if (typeof lat !== 'number' || typeof lng !== 'number' || !isInsideIndonesia(lat, lng)) continue;
      if (typeof c.score === 'number' && c.score < 66) continue;
      const fullAddr = (c.attributes?.Match_addr || c.address || '').trim();
      if (!fullAddr) continue;
      const shortName = (c.attributes?.PlaceName || fullAddr.split(',')[0] || fullAddr).trim();
      const key = `${fullAddr.toLowerCase()}|${lat.toFixed(4)}|${lng.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        displayName: fullAddr,
        shortName,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        type: c.attributes?.Type || 'Jalan / Area',
        source: 'arcgis',
      });
    }
    return out.slice(0, limit);
  } catch {
    return [];
  }
}

async function searchNominatimIndonesia(query: string, limit = 6): Promise<GeocodeSuggestion[]> {
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('countrycodes', 'id');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', String(limit));

    const data = await fetchJsonWithTimeout<
      Array<{ display_name: string; name?: string; lat: string; lon: string; type?: string; addresstype?: string }>
    >(url.toString(), 4500);

    if (Array.isArray(data) && data.length > 0) {
      return data
        .map((item) => {
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          const parts = item.display_name.split(',').map((s) => s.trim());
          return {
            displayName: item.display_name,
            shortName: item.name || parts.slice(0, 2).join(', '),
            lat: Number(lat.toFixed(6)),
            lng: Number(lng.toFixed(6)),
            type: item.addresstype || item.type || 'lokasi',
            source: 'osm' as const,
          };
        })
        .filter((x) => isInsideIndonesia(x.lat, x.lng));
    }
  } catch {
    // Ignore
  }
  return [];
}

export async function searchIndonesianLocationsEdge(query: string, limit = 6): Promise<GeocodeSuggestion[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const rawCoordMatch = trimmed.match(/^\s*(-?\d{1,2}\.\d{3,})\s*[,;\s]\s*(-?\d{2,3}\.\d{3,})\s*$/);
  if (rawCoordMatch) {
    const lat = Number(parseFloat(rawCoordMatch[1]).toFixed(6));
    const lng = Number(parseFloat(rawCoordMatch[2]).toFixed(6));
    if (isInsideIndonesia(lat, lng)) {
      const label = await reverseGeocodeIndonesiaEdge(lat, lng);
      return [
        {
          displayName: label,
          shortName: label.split(',')[0].trim() || `Koordinat ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
          lat,
          lng,
          type: 'Koordinat Langsung',
          source: 'direct',
        },
      ];
    }
  }

  if (/google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(trimmed)) {
    const resolved = await resolveGoogleMapsShareUrlEdge(trimmed);
    if (resolved) return [resolved];
  }

  const arc = await searchArcGisIndonesia(trimmed, limit);
  if (arc.length > 0) return arc;
  return searchNominatimIndonesia(trimmed, limit);
}

export async function reverseGeocodeIndonesiaEdge(lat: number, lng: number): Promise<string> {
  try {
    const url = new URL(ARCGIS_REVERSE_URL);
    url.searchParams.set('location', `${lng.toFixed(6)},${lat.toFixed(6)}`);
    url.searchParams.set('langCode', 'ID');
    url.searchParams.set('f', 'pjson');

    const data = await fetchJsonWithTimeout<{
      address?: {
        Match_addr?: string;
        Address?: string;
        Neighborhood?: string;
        District?: string;
        City?: string;
        Subregion?: string;
        Region?: string;
      };
    }>(url.toString(), 4500);

    const a = data?.address;
    if (a) {
      const parts = [a.Address, a.Neighborhood || a.District, a.City || a.Subregion, a.Region]
        .map((s) => (s || '').trim())
        .filter(Boolean);
      const uniqueParts = [...new Set(parts)];
      if (uniqueParts.length >= 2) return uniqueParts.join(', ');
      if (a.Match_addr) return a.Match_addr;
    }
  } catch {
    // Fall through
  }

  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lng));
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('zoom', '16');
    const data = await fetchJsonWithTimeout<{
      display_name?: string;
      address?: { road?: string; suburb?: string; village?: string; city_district?: string; city?: string; state?: string };
    }>(url.toString(), 4500);
    if (data?.address) {
      const a = data.address;
      const concise = [a.road, a.suburb || a.village || a.city_district, a.city, a.state].filter(Boolean);
      if (concise.length >= 2) return concise.join(', ');
    }
    if (data?.display_name) return data.display_name.split(',').slice(0, 3).join(', ').trim();
  } catch {
    // Ignore
  }

  return `Koordinat ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
