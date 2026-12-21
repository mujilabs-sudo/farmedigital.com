import type { AnchorPOI, AnchorType, BusinessCategoryConfig } from '../shared/types.ts';
import { ANCHOR_LABELS } from '../shared/categories.ts';
import { haversineMeters } from './geo.ts';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const ARCGIS_FIND_CANDIDATES_URL =
  'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates';

const USER_AGENT = 'LokaMeter-UMKM-Indonesia/1.0 (anchor-poi-intelligence)';

interface OverpassElement {
  id: number;
  type: 'node' | 'way' | 'relation';
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface RawAnchorRecord {
  id: string;
  name: string;
  type: AnchorType;
  lat: number;
  lng: number;
}

const rawAnchorCache = new Map<
  string,
  { ts: number; items: RawAnchorRecord[]; sourceLabel: string }
>();
const CACHE_TTL_MS = 20 * 60 * 1000;

function classifyOsmAnchor(tags: Record<string, string>): AnchorType | null {
  if (tags.amenity === 'university' || tags.amenity === 'college') return 'university';
  if (tags.amenity === 'school') return 'school';
  if (
    tags.railway === 'station' ||
    tags.railway === 'halt' ||
    tags.railway === 'subway_entrance' ||
    tags.public_transport === 'station' ||
    tags.amenity === 'bus_station'
  ) {
    return 'transit';
  }
  if (tags.amenity === 'hospital') return 'hospital';
  if (tags.amenity === 'clinic' || tags.healthcare === 'clinic') return 'clinic';
  if (tags.shop === 'mall' || tags.shop === 'department_store') return 'mall';
  if (tags.amenity === 'marketplace' || tags.shop === 'supermarket') return 'market';
  if (tags.office || tags.building === 'office' || tags.building === 'commercial') return 'office';
  if (tags.tourism === 'hotel') return 'hotel';
  if (tags.building === 'apartments' || tags.residential === 'apartments') return 'residential';
  if (tags.amenity === 'place_of_worship') return 'mosque';
  return null;
}

async function querySingleOverpass(
  endpoint: string,
  query: string,
  timeoutMs: number
): Promise<OverpassElement[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT,
      },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (!text.startsWith('{')) throw new Error('Non-JSON Overpass response');
    const json = JSON.parse(text) as { elements?: OverpassElement[]; remark?: string };
    if (json.remark) throw new Error('Overpass tidak menyelesaikan pencarian.');
    if (!Array.isArray(json.elements)) throw new Error('Invalid Overpass JSON');
    return json.elements;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOverpassJson(query: string, timeoutMs = 12000): Promise<OverpassElement[]> {
  try {
    return await Promise.any(
      OVERPASS_ENDPOINTS.map((ep) => querySingleOverpass(ep, query, timeoutMs))
    );
  } catch {
    throw new Error('Semua server Overpass gagal merespons.');
  }
}

interface ArcGisCandidate {
  address?: string;
  location?: { x: number; y: number };
  attributes?: { PlaceName?: string; Type?: string };
}

const ARCGIS_BUCKETS: Array<{ bucket: string; categories: string; maxLocations: number }> = [
  { bucket: 'transit', categories: 'Train Station,Metro Station,Bus Station,Transit Center', maxLocations: 12 },
  { bucket: 'university', categories: 'College', maxLocations: 14 },
  { bucket: 'school', categories: 'School', maxLocations: 14 },
  { bucket: 'health', categories: 'Hospital,Medical Clinic', maxLocations: 16 },
  { bucket: 'mall', categories: 'Shopping Center,Department Store', maxLocations: 16 },
  { bucket: 'market', categories: 'Supermarket,Market', maxLocations: 14 },
  { bucket: 'office', categories: 'Business Facility,Government Office', maxLocations: 16 },
  { bucket: 'stay', categories: 'Hotel', maxLocations: 18 },
  { bucket: 'mosque', categories: 'Place of Worship', maxLocations: 12 },
];

const JUNK_GENERIC_REGEX =
  /^(parkiran|parkir|jalan|jl\.?|gang|gg\.?|tol|rumah\s+(pak|bu|h\.?|ibu|bpk)|pangkalan\s|atm\s)/i;

/**
 * Strictly verify & normalize Indonesian POI names from ArcGIS World POI categories
 * so low-signal crowd-sourced noise (tiny warungs, personal houses, parking lots) is excluded.
 */
function classifyAndVerifyArcGisPoi(
  bucket: string,
  rawName: string,
  esriType: string
): { type: AnchorType; cleanName: string } | null {
  const name = rawName.replace(/\s+/g, ' ').trim();
  if (name.length < 3 || JUNK_GENERIC_REGEX.test(name)) return null;

  const lower = name.toLowerCase();

  if (bucket === 'transit') {
    if (/\b(parkir|parkiran|warung|toko|kios|pangkalan ojek)\b/i.test(lower)) return null;
    let cleanName = name;
    if (
      esriType === 'Metro Station' &&
      !/(mrt|lrt|stasiun|station)/i.test(cleanName)
    ) {
      cleanName = `Stasiun MRT ${cleanName}`;
    } else if (
      esriType === 'Train Station' &&
      !/(stasiun|st\.?\s|station|krl|mrt|lrt)/i.test(cleanName)
    ) {
      cleanName = `Stasiun ${cleanName}`;
    } else if (/^st\.?\s+/i.test(cleanName)) {
      cleanName = cleanName.replace(/^st\.?\s+/i, 'Stasiun ');
    }
    return { type: 'transit', cleanName };
  }

  if (bucket === 'university') {
    if (/\b(kursus|bimbel|home\s|rumah\s|kost|kosan|mts\b|smp\b|sma\b|sdn?\b|tk\b)\b/i.test(lower)) {
      return null;
    }
    if (
      /\b(universitas|university|institut|institute|kampus|campus|stie|stikom|stkip|stai|politeknik|akademi|sekolah tinggi|fakultas|unpad|itb|ugm|undip|unair|binus|trisakti|untar|upn|uin|iain|pascasarjana|banking school|lppi|college|perguruan tinggi)\b/i.test(
        lower
      )
    ) {
      return { type: 'university', cleanName: name };
    }
    return null;
  }

  if (bucket === 'school') {
    if (/\b(gym|music|lab\.|laboratorium|pascasarjana|kursus|bimbel|sanggar)\b/i.test(lower)) {
      return null;
    }
    if (
      /\b(sdn?|smpn?|sman?|smkn?|mts|man\s+\d|tk\s+|paud|sekolah|school|sph\b|madrasah|pesantren|al-?azhar|penabur|high school|elementary|smp-sma|sd-smp)\b/i.test(
        lower
      )
    ) {
      return { type: 'school', cleanName: name };
    }
    return null;
  }

  if (bucket === 'health') {
    if (/\b(pijat|refleksi|bekam|totok|vaksin|pengajian|salon|spa|barber|doping|hydraulic)\b/i.test(lower)) {
      return null;
    }
    if (/\b(rs|rsu|rsud|rsia|rsgm|rumah sakit|hospital)\b/i.test(lower)) {
      return { type: 'hospital', cleanName: name };
    }
    if (/\b(klinik|clinic|puskesmas|poliklinik|medical center|healthcare|balai pengobatan)\b/i.test(lower)) {
      return { type: 'clinic', cleanName: name };
    }
    return null;
  }

  if (bucket === 'mall') {
    if (/\b(warung|toko|counter|service|reload|birdshop|tattoo|plakat|networks|jbl|pangkalan|parkir)\b/i.test(lower)) {
      return null;
    }
    if (
      /\b(mall|mal\b|plaza|square|town\s?square|trade\s?center|supermall|citywalk|galleria|itc\b|pasaraya|aeon|transmart|living world|central park|summarecon|ciputra|lippo|pacific place|senayan|kota kasablanka|pondok indah|bintaro jaya|paris van java|cihampelas walk|paskal|tunjungan|pakuwon|galaxy|beachwalk|shopping center|department store|grand\s)/i.test(
        lower
      )
    ) {
      return { type: 'mall', cleanName: name };
    }
    return null;
  }

  if (bucket === 'market') {
    if (/\b(warung|betta|guppy|unggas|ppob|burung|bird|reload|agen beras|kios)\b/i.test(lower)) {
      return null;
    }
    if (
      /\b(pasar|market|supermarket|swalayan|hypermart|super\s?indo|superindo|lotte\s?mart|ranch|farmers|transmart|hero\b|hari\s?hari|naga|tip\s?top|grand\s?lucky|foodhall|yogya|griya|borma|minimarket|indomaret|alfamart|alfamidi|mart\b)\b/i.test(
        lower
      )
    ) {
      return { type: 'market', cleanName: name };
    }
    return null;
  }

  if (bucket === 'office') {
    if (/\b(service|komputer|warung|toko|pospay|balai pertemuan|rw\s|rt\s|gotix|easypay)\b/i.test(lower)) {
      return null;
    }
    if (
      /\b(pt\.?\s|cv\.?\s|kantor|office|gedung|tower|building|menara|graha|wisma|kanwil|balai kota|walikota|kecamatan|kelurahan|lurah|camat|dinas|kementerian|pemda|pemkot|pemprov|bpn|imigrasi|paspor|bank\s|bni|bri|bca|mandiri|btn|coworking|business park|unit layanan)\b/i.test(
        lower
      )
    ) {
      return { type: 'office', cleanName: name };
    }
    return null;
  }

  if (bucket === 'stay') {
    // Reclassify Indonesian apartments, kos-kosan, residences & clusters cleanly into 'residential'
    if (
      /\b(apartemen|apartment|residence|residences|condo|condominium|kost|kosan|kos\s|asrama|perumahan|cluster|klaster|mansion|kvr|townhouse|pondokan)\b/i.test(
        lower
      )
    ) {
      return { type: 'residential', cleanName: name };
    }
    if (
      /\b(hotel|resort|inn\b|suites?|reddoorz|oyo\b|fave|ibis|swiss-?bel|aston|harris|santika|horison|mercure|novotel|whiz|amaroossa|pullman|sheraton|marriott|hyatt|hilton|kempinski|shangri|alila|veranda|liberta|monopoli)\b/i.test(
        lower
      )
    ) {
      return { type: 'hotel', cleanName: name };
    }
    return null;
  }

  if (bucket === 'mosque') {
    if (/\b(company|rumah\s|warung|toko)\b/i.test(lower)) return null;
    if (/\b(masjid|mesjid|mosque|musholla|mushola|gereja|church|vihara|wihara|pura\s|klenteng|katedral)\b/i.test(lower)) {
      return { type: 'mosque', cleanName: name };
    }
    return null;
  }

  return null;
}

/**
 * Tier 1: Enterprise-grade ArcGIS World Geocoding POI collector (zero API key, global CDN, ~1.8-2.8s).
 */
async function fetchAnchorsArcGis(
  lat: number,
  lng: number,
  radiusMeters: number
): Promise<RawAnchorRecord[]> {
  const latDelta = radiusMeters / 111_320;
  const lngDelta = radiusMeters / (111_320 * Math.cos((lat * Math.PI) / 180));
  const searchExtent = `${(lng - lngDelta).toFixed(5)},${(lat - latDelta).toFixed(5)},${(
    lng + lngDelta
  ).toFixed(5)},${(lat + latDelta).toFixed(5)}`;

  const results = await Promise.all(
    ARCGIS_BUCKETS.map(async (b) => {
      const url = new URL(ARCGIS_FIND_CANDIDATES_URL);
      url.searchParams.set('category', b.categories);
      url.searchParams.set('location', `${lng.toFixed(6)},${lat.toFixed(6)}`);
      url.searchParams.set('searchExtent', searchExtent);
      url.searchParams.set('maxLocations', String(b.maxLocations));
      url.searchParams.set('outFields', 'PlaceName,Type');
      url.searchParams.set('f', 'pjson');

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const res = await fetch(url.toString(), {
          signal: controller.signal,
          headers: { 'User-Agent': USER_AGENT },
        });
        if (!res.ok) return [] as RawAnchorRecord[];
        const json = (await res.json()) as { candidates?: ArcGisCandidate[] };
        if (!Array.isArray(json.candidates)) return [];

        const bucketItems: RawAnchorRecord[] = [];
        for (const c of json.candidates) {
          const rawName = (c.attributes?.PlaceName || c.address || '').trim();
          const esriType = c.attributes?.Type || '';
          const cLat = c.location?.y;
          const cLng = c.location?.x;
          if (!rawName || typeof cLat !== 'number' || typeof cLng !== 'number') continue;

          const verified = classifyAndVerifyArcGisPoi(b.bucket, rawName, esriType);
          if (!verified) continue;

          const nameSlug = verified.cleanName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')
            .slice(0, 28);
          bucketItems.push({
            id: `arc-${verified.type}-${nameSlug}-${cLat.toFixed(5)}-${cLng.toFixed(5)}`,
            name: verified.cleanName,
            type: verified.type,
            lat: cLat,
            lng: cLng,
          });
        }
        return bucketItems;
      } catch {
        return [] as RawAnchorRecord[];
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return results.flat();
}

/**
 * Tier 2 Fallback: Fast node-only BBOX Overpass query (zero slow building-polygon scans).
 */
async function fetchAnchorsFastOverpass(
  lat: number,
  lng: number,
  radiusMeters: number
): Promise<RawAnchorRecord[]> {
  const latDelta = radiusMeters / 111_320;
  const lngDelta = radiusMeters / (111_320 * Math.cos((lat * Math.PI) / 180));
  const bb = `${(lat - latDelta).toFixed(5)},${(lng - lngDelta).toFixed(5)},${(
    lat + latDelta
  ).toFixed(5)},${(lng + lngDelta).toFixed(5)}`;

  const query = `
[out:json][timeout:6];
(
  node["amenity"="university"](${bb});
  node["amenity"="college"](${bb});
  node["amenity"="school"](${bb});
  node["amenity"="hospital"](${bb});
  node["amenity"="clinic"](${bb});
  node["amenity"="marketplace"](${bb});
  node["amenity"="bus_station"](${bb});
  node["amenity"="place_of_worship"](${bb});
  node["railway"="station"](${bb});
  node["railway"="halt"](${bb});
  node["public_transport"="station"](${bb});
  node["shop"="mall"](${bb});
  node["shop"="department_store"](${bb});
  node["shop"="supermarket"](${bb});
  node["tourism"="hotel"](${bb});
  node["office"]["name"](${bb});
);
out 180;
`;

  try {
    const elements = await Promise.any(
      OVERPASS_ENDPOINTS.map((ep) => querySingleOverpass(ep, query, 5000))
    );
    const items: RawAnchorRecord[] = [];
    for (const el of elements) {
      const tags = el.tags;
      if (!tags) continue;
      let name = (tags.name || tags['name:id'] || tags.brand || '').trim();
      if (!name) continue;
      const elLat = el.lat ?? el.center?.lat;
      const elLng = el.lon ?? el.center?.lon;
      if (typeof elLat !== 'number' || typeof elLng !== 'number') continue;
      const type = classifyOsmAnchor(tags);
      if (!type) continue;
      if (
        (tags.railway === 'station' || tags.railway === 'halt') &&
        !/(stasiun|mrt|lrt|krl|halte|terminal|station)/i.test(name)
      ) {
        name = `Stasiun ${name}`;
      }
      items.push({
        id: `ovp-${el.type}-${el.id}`,
        name,
        type,
        lat: elLat,
        lng: elLng,
      });
    }
    return items;
  } catch {
    return [];
  }
}

export async function collectAnchorPOIs(
  lat: number,
  lng: number,
  radiusMeters: number,
  category?: BusinessCategoryConfig
): Promise<{ anchors: AnchorPOI[]; sourceLabel: string; fetchUnavailable: boolean }> {
  const isWideRadius = radiusMeters > 3500;
  // Minimum 1.8 km anchor scan so nearby stations, malls, campuses & offices feeding the street are captured even on 500m-1km scans
  const effectiveRadius = Math.min(Math.max(radiusMeters, 1800), 3500);
  const cacheKey = `${lat}:${lng}:${effectiveRadius}`;

  let rawItems: RawAnchorRecord[] = [];
  let sourceLabel = 'ArcGIS World Geospatial Anchor POIs';
  let fetchUnavailable = false;

  const cached = rawAnchorCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    rawItems = cached.items;
    sourceLabel = cached.sourceLabel;
  } else {
    // 1. Primary: Enterprise ArcGIS World POI Service (fast, reliable, zero API key)
    const arcItems = await fetchAnchorsArcGis(lat, lng, effectiveRadius);

    if (arcItems.length >= 8) {
      rawItems = arcItems;
      sourceLabel = isWideRadius
        ? 'ArcGIS World POI (Koridor Inti 3,5 km)'
        : 'ArcGIS World POI (Live Anchor Geospasial)';
    } else {
      // 2. Fallback: Fast node-only Overpass if ArcGIS returned sparse results
      const ovpItems = await fetchAnchorsFastOverpass(lat, lng, effectiveRadius);
      rawItems = [...arcItems, ...ovpItems];
      if (rawItems.length > 0) {
        sourceLabel =
          arcItems.length > 0 && ovpItems.length > 0
            ? 'Hybrid Geospasial (ArcGIS + OpenStreetMap Live POIs)'
            : ovpItems.length > 0
              ? 'OpenStreetMap Overpass (Live Anchor POIs)'
              : 'ArcGIS World POI (Live Anchor Geospasial)';
      } else {
        fetchUnavailable = true;
        sourceLabel = 'Geospasial POI (Data Anchor Terbatas di Area Ini)';
      }
    }

    if (rawItems.length > 0) {
      rawAnchorCache.set(cacheKey, { ts: Date.now(), items: rawItems, sourceLabel });
    }
  }

  // Deduplicate by normalized core name + proximity and compute exact distance & ideal match for THIS category
  const seenKeys = new Set<string>();
  const acceptedCoords: Array<{ type: AnchorType; lat: number; lng: number; norm: string }> = [];
  const anchors: AnchorPOI[] = [];

  for (const item of rawItems) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
    const dist = haversineMeters(lat, lng, item.lat, item.lng);
    if (dist > effectiveRadius) continue;

    const normName = item.name
      .toLowerCase()
      .replace(/^stasiun\s+(mrt\s+)?/i, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const dedupeKey = `${item.type}:${normName}`;
    if (seenKeys.has(dedupeKey)) continue;

    // Also skip near-identical coordinate duplicates of the same anchor type (< 45m apart with overlapping words)
    const isNearDuplicate = acceptedCoords.some(
      (prev) =>
        prev.type === item.type &&
        haversineMeters(prev.lat, prev.lng, item.lat, item.lng) < 45 &&
        (prev.norm.includes(normName) || normName.includes(prev.norm))
    );
    if (isNearDuplicate) continue;

    seenKeys.add(dedupeKey);
    acceptedCoords.push({ type: item.type, lat: item.lat, lng: item.lng, norm: normName });

    anchors.push({
      id: item.id,
      name: item.name,
      type: item.type,
      typeLabel: ANCHOR_LABELS[item.type],
      lat: item.lat,
      lng: item.lng,
      distanceMeters: dist,
      isIdealForBusiness: false,
    });
  }

  const within = anchors.filter(a => a.distanceMeters <= radiusMeters);
  const outside = anchors.length - within.length;
  return {
    anchors: category ? selectSectorAnchors(within, category) : within.sort((a,b) => a.distanceMeters - b.distanceMeters),
    sourceLabel: `${sourceLabel} · pencarian ${effectiveRadius} m · ${outside} titik di luar radius analisis dikecualikan`,
    fetchUnavailable,
  };
}

export function selectSectorAnchors(items: AnchorPOI[], category: BusinessCategoryConfig) {
  const anchors = items.map(a => ({ ...a, isIdealForBusiness: category.idealAnchors.includes(a.type) }));
  anchors.sort((a, b) => {
    if (a.isIdealForBusiness !== b.isIdealForBusiness) {
      return a.isIdealForBusiness ? -1 : 1;
    }
    return a.distanceMeters - b.distanceMeters;
  });

  // Ensure balanced diversity across anchor types (max 7 per type) so one dense type (e.g. kos/SD) doesn't crowd out stations, campuses, or malls
  const perTypeCount = new Map<AnchorType, number>();
  const balanced: AnchorPOI[] = [];
  for (const a of anchors) {
    const c = perTypeCount.get(a.type) ?? 0;
    if (c >= 7) continue;
    perTypeCount.set(a.type, c + 1);
    balanced.push(a);
    if (balanced.length >= 42) break;
  }

  return balanced;
}
