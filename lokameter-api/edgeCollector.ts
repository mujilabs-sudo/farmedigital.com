import type {
  BusinessCategoryConfig,
  CompetitorContactInfo,
  DataSourceMode,
  GoogleMapsReview,
  RawCompetitor,
} from './shared/types.ts';
import { buildSimilaritySearchQueries } from './shared/productSimilarity.ts';
import { haversineMeters } from './server/geo.ts';
import { fetchOverpassJson } from './server/anchorCollector.ts';
import {
  extractPublicContactsFromWebsite,
  formatIndonesianPhone,
} from './server/contactExtractor.ts';

const ARCGIS_FIND_URL =
  'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates';
const ARCGIS_SUGGEST_URL =
  'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/suggest';
const USER_AGENT = 'LokaMeter-UMKM-Indonesia/1.0 (edge-collector)';

const ARCGIS_CATEGORY_MAP: Record<string, string[]> = {
  coffee_shop: ['Coffee Shop', 'Cafe'],
  warung_makan: ['Indonesian Food,Restaurant,Fast Food', 'Food'],
  minuman_boba: ['Ice Cream Shop,Tea House,Juice Bar,Bubble Tea', 'Coffee Shop'],
  barbershop: ['Barber Shop,Beauty Salon'],
  laundry: ['Laundry'],
  apotek: ['Pharmacy'],
  klinik_gigi: ['Dentist,Medical Clinic'],
  toko_sembako: ['Convenience Store,Grocery,Market'],
  bengkel_cuci: ['Auto Repair,Car Wash'],
  bakery_kue: ['Bakery'],
  pet_shop: ['Pet Store,Veterinarian'],
  gym_fitness: ['Fitness Center,Gym'],
};

export interface EdgeCollectResult {
  competitors: RawCompetitor[];
  primarySource: 'google_maps_scrape' | 'google_places_api' | 'serpapi' | 'osm_overpass';
  primarySourceLabel: string;
  queriesUsed: string[];
  totalRawFound: number;
  notes: string[];
  usedFallback: boolean;
}

interface ArcGisBizCandidate {
  address?: string;
  location?: { x: number; y: number };
  attributes?: {
    PlaceName?: string;
    Place_addr?: string;
    Type?: string;
    Phone?: string;
    URL?: string;
    Match_addr?: string;
  };
}

function buildSearchExtent(lat: number, lng: number, radiusMeters: number): string {
  const buffered = Math.max(radiusMeters * 1.15, 600);
  const latD = buffered / 111_320;
  const lngD = buffered / (111_320 * Math.cos((lat * Math.PI) / 180));
  return `${(lng - lngD).toFixed(5)},${(lat - latD).toFixed(5)},${(lng + lngD).toFixed(5)},${(
    lat + latD
  ).toFixed(5)}`;
}

function dedupeRawCompetitors(items: RawCompetitor[]): RawCompetitor[] {
  const out: RawCompetitor[] = [];
  for (const item of items) {
    const normName = item.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const dup = out.find((e) => {
      const eNorm = e.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      const dist = haversineMeters(e.lat, e.lng, item.lat, item.lng);
      return (normName === eNorm && dist < 120) || (dist < 22 && normName.slice(0, 6) === eNorm.slice(0, 6));
    });
    if (!dup) {
      out.push(item);
    } else {
      if (!dup.phone && item.phone) {
        dup.phone = item.phone;
        dup.whatsappUrl = item.whatsappUrl;
      }
      if (!dup.website && item.website) dup.website = item.website;
      if (dup.rating === null && item.rating !== null) {
        dup.rating = item.rating;
        dup.reviewCount = item.reviewCount;
      }
    }
  }
  return out;
}

async function queryArcGisPlaces(params: {
  category?: string;
  singleLine?: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  maxLocations?: number;
}): Promise<RawCompetitor[]> {
  const url = new URL(ARCGIS_FIND_URL);
  if (params.category) url.searchParams.set('category', params.category);
  if (params.singleLine) url.searchParams.set('SingleLine', params.singleLine);
  url.searchParams.set('location', `${params.lng.toFixed(6)},${params.lat.toFixed(6)}`);
  url.searchParams.set('searchExtent', buildSearchExtent(params.lat, params.lng, params.radiusMeters));
  url.searchParams.set('maxLocations', String(params.maxLocations || 50));
  url.searchParams.set('outFields', 'PlaceName,Place_addr,Type,Phone,URL,Match_addr');
  url.searchParams.set('f', 'pjson');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { candidates?: ArcGisBizCandidate[] };
    if (!Array.isArray(data.candidates)) return [];

    const items: RawCompetitor[] = [];
    for (const c of data.candidates) {
      const name = (c.attributes?.PlaceName || '').trim();
      const cLat = c.location?.y;
      const cLng = c.location?.x;
      if (!name || name.length < 2 || typeof cLat !== 'number' || typeof cLng !== 'number') continue;

      const dist = haversineMeters(params.lat, params.lng, cLat, cLng);
      if (dist > params.radiusMeters * 1.15) continue;

      const formattedPhone = formatIndonesianPhone(c.attributes?.Phone);
      const rawWebsite = (c.attributes?.URL || '').trim();
      const website = rawWebsite && /^https?:\/\//i.test(rawWebsite) ? rawWebsite : rawWebsite ? `https://${rawWebsite}` : null;
      const addr = (c.attributes?.Place_addr || c.attributes?.Match_addr || '').trim() || 'Tercatat di Peta Indonesia';
      const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${name} ${cLat.toFixed(5)},${cLng.toFixed(5)}`
      )}`;

      items.push({
        id: `arc-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${cLat.toFixed(5)}-${cLng.toFixed(5)}`,
        name,
        category: c.attributes?.Type || params.category?.split(',')[0] || 'Usaha Lokal',
        address: addr,
        lat: Number(cLat.toFixed(6)),
        lng: Number(cLng.toFixed(6)),
        rating: null,
        reviewCount: 0,
        priceLevel: null,
        openingHoursText: null,
        is24Hours: false,
        closesLate: false,
        googleMapsUrl: mapsUrl,
        source: 'osm_overpass',
        phone: formattedPhone.phone,
        whatsappUrl: formattedPhone.whatsappUrl,
        email: null,
        website,
        instagramUrl: null,
        contactEnriched: Boolean(formattedPhone.phone || website),
        isPermanentlyClosed: false,
      });
    }
    return items;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function queryGooglePlacesNew(opts: {
  query: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  apiKey: string;
}): Promise<RawCompetitor[]> {
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': opts.apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.primaryTypeDisplayName,places.googleMapsUri,places.nationalPhoneNumber,places.websiteUri,places.businessStatus',
    },
    body: JSON.stringify({
      textQuery: opts.query,
      languageCode: 'id',
      regionCode: 'ID',
      maxResultCount: 20,
      locationBias: {
        circle: {
          center: { latitude: opts.lat, longitude: opts.lng },
          radius: Math.min(50000, Math.max(200, opts.radiusMeters)),
        },
      },
    }),
  });
  if (!res.ok) throw new Error(`Google Places API HTTP ${res.status}`);
  const data = (await res.json()) as {
    places?: Array<{
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      rating?: number;
      userRatingCount?: number;
      primaryTypeDisplayName?: { text?: string };
      googleMapsUri?: string;
      nationalPhoneNumber?: string;
      websiteUri?: string;
      businessStatus?: string;
    }>;
  };

  return (data.places || [])
    .filter((p) => p.displayName?.text && typeof p.location?.latitude === 'number' && typeof p.location?.longitude === 'number')
    .map((p) => {
      const formattedPhone = formatIndonesianPhone(p.nationalPhoneNumber);
      return {
        id: `gp-${p.id || crypto.randomUUID()}`,
        name: p.displayName!.text!,
        category: p.primaryTypeDisplayName?.text || opts.query,
        address: p.formattedAddress || 'Google Places',
        lat: p.location!.latitude!,
        lng: p.location!.longitude!,
        rating: typeof p.rating === 'number' ? p.rating : null,
        reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
        priceLevel: null,
        openingHoursText: null,
        is24Hours: false,
        closesLate: false,
        googleMapsUrl:
          p.googleMapsUri ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.displayName!.text!)}`,
        source: 'google_places_api' as const,
        phone: formattedPhone.phone,
        whatsappUrl: formattedPhone.whatsappUrl,
        email: null,
        website: p.websiteUri || null,
        instagramUrl: null,
        contactEnriched: Boolean(formattedPhone.phone || p.websiteUri),
        isPermanentlyClosed: p.businessStatus === 'CLOSED_PERMANENTLY',
      };
    });
}

async function querySerpApiGoogleMaps(opts: {
  query: string;
  lat: number;
  lng: number;
  apiKey: string;
}): Promise<RawCompetitor[]> {
  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google_maps');
  url.searchParams.set('q', opts.query);
  url.searchParams.set('ll', `@${opts.lat.toFixed(6)},${opts.lng.toFixed(6)},15z`);
  url.searchParams.set('hl', 'id');
  url.searchParams.set('gl', 'id');
  url.searchParams.set('api_key', opts.apiKey);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`SerpApi HTTP ${res.status}`);
  const data = (await res.json()) as {
    local_results?: Array<{
      place_id?: string;
      title?: string;
      type?: string;
      address?: string;
      gps_coordinates?: { latitude?: number; longitude?: number };
      rating?: number;
      reviews?: number;
      phone?: string;
      website?: string;
      open_state?: string;
    }>;
  };

  return (data.local_results || [])
    .filter((r) => r.title && typeof r.gps_coordinates?.latitude === 'number' && typeof r.gps_coordinates?.longitude === 'number')
    .map((r) => {
      const formattedPhone = formatIndonesianPhone(r.phone);
      const closed = /tutup permanen|permanently closed/i.test(r.open_state || '');
      return {
        id: `serp-${r.place_id || crypto.randomUUID()}`,
        name: r.title!,
        category: r.type || opts.query,
        address: r.address || 'Google Maps',
        lat: r.gps_coordinates!.latitude!,
        lng: r.gps_coordinates!.longitude!,
        rating: typeof r.rating === 'number' ? r.rating : null,
        reviewCount: typeof r.reviews === 'number' ? r.reviews : 0,
        priceLevel: null,
        openingHoursText: r.open_state || null,
        is24Hours: /24 jam|24 hours/i.test(r.open_state || ''),
        closesLate: /22:|23:|00:|24 jam/i.test(r.open_state || ''),
        googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${r.title} ${r.gps_coordinates!.latitude},${r.gps_coordinates!.longitude}`
        )}`,
        source: 'serpapi' as const,
        phone: formattedPhone.phone,
        whatsappUrl: formattedPhone.whatsappUrl,
        email: null,
        website: r.website || null,
        instagramUrl: null,
        contactEnriched: Boolean(formattedPhone.phone || r.website),
        isPermanentlyClosed: closed,
      };
    });
}

async function queryOsmCompetitors(
  category: BusinessCategoryConfig,
  lat: number,
  lng: number,
  radiusMeters: number
): Promise<RawCompetitor[]> {
  const r = Math.min(radiusMeters, 8000);
  const filters = (category.osmFilters || [])
    .slice(0, 3)
    .map((f) => `node["${f.key}"="${f.value}"](around:${r},${lat.toFixed(5)},${lng.toFixed(5)});`)
    .join('\n');
  if (!filters) return [];

  const els = await fetchOverpassJson(`[out:json][timeout:6];(${filters});out 60;`, 7000);
  const out: RawCompetitor[] = [];
  for (const el of els) {
    const name = el.tags?.name?.trim();
    const cLat = el.lat ?? el.center?.lat;
    const cLng = el.lon ?? el.center?.lon;
    if (!name || typeof cLat !== 'number' || typeof cLng !== 'number') continue;
    const rawPhone = el.tags?.phone || el.tags?.['contact:phone'] || el.tags?.['contact:whatsapp'];
    const formattedPhone = formatIndonesianPhone(rawPhone);
    const website = el.tags?.website || el.tags?.['contact:website'] || null;
    out.push({
      id: `osm-${el.id}`,
      name,
      category: el.tags?.cuisine || el.tags?.shop || el.tags?.amenity || category.shortLabel,
      address: el.tags?.['addr:street'] || el.tags?.['addr:full'] || 'OpenStreetMap Indonesia',
      lat: Number(cLat.toFixed(6)),
      lng: Number(cLng.toFixed(6)),
      rating: null,
      reviewCount: 0,
      priceLevel: null,
      openingHoursText: el.tags?.opening_hours || null,
      is24Hours: /24\/7/i.test(el.tags?.opening_hours || ''),
      closesLate: /22:|23:|24\/7/i.test(el.tags?.opening_hours || ''),
      googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${name} ${cLat.toFixed(5)},${cLng.toFixed(5)}`
      )}`,
      source: 'osm_overpass',
      phone: formattedPhone.phone,
      whatsappUrl: formattedPhone.whatsappUrl,
      email: el.tags?.email || el.tags?.['contact:email'] || null,
      website,
      instagramUrl: null,
      contactEnriched: Boolean(formattedPhone.phone || website),
      isPermanentlyClosed: false,
    });
  }
  return out;
}

async function queryArcGisSuggestPlaces(params: {
  keyword: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  maxResolve?: number;
}): Promise<RawCompetitor[]> {
  const sugUrl = new URL(ARCGIS_SUGGEST_URL);
  sugUrl.searchParams.set('text', params.keyword);
  sugUrl.searchParams.set('location', `${params.lng.toFixed(6)},${params.lat.toFixed(6)}`);
  sugUrl.searchParams.set('searchExtent', buildSearchExtent(params.lat, params.lng, params.radiusMeters));
  sugUrl.searchParams.set('maxSuggestions', String(Math.min(15, params.maxResolve || 14)));
  sugUrl.searchParams.set('f', 'pjson');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  let suggestions: Array<{ text?: string; magicKey?: string; isCollection?: boolean }> = [];
  try {
    const res = await fetch(sugUrl.toString(), {
      signal: controller.signal,
      headers: { 'User-Agent': USER_AGENT },
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      suggestions?: Array<{ text?: string; magicKey?: string; isCollection?: boolean }>;
    };
    suggestions = (json.suggestions || []).filter((s) => s.text && s.magicKey && !s.isCollection);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }

  if (suggestions.length === 0) return [];
  const toResolve = suggestions.slice(0, params.maxResolve || 14);
  const resolved: Array<RawCompetitor | null> = [];

  // Resolve in batches of 5 to avoid ArcGIS per-POP concurrency throttling alongside Anchor POI calls
  for (let i = 0; i < toResolve.length; i += 5) {
    const chunk = toResolve.slice(i, i + 5);
    const batchResults = await Promise.all(
      chunk.map(async (s): Promise<RawCompetitor | null> => {
        const fu = new URL(ARCGIS_FIND_URL);
        fu.searchParams.set('SingleLine', s.text!);
        fu.searchParams.set('magicKey', s.magicKey!);
        fu.searchParams.set('outFields', 'PlaceName,Place_addr,Type,Phone,URL,Match_addr');
        fu.searchParams.set('maxLocations', '1');
        fu.searchParams.set('f', 'pjson');

        const cCtrl = new AbortController();
        const cTimer = setTimeout(() => cCtrl.abort(), 6500);
        try {
          const r = await fetch(fu.toString(), {
            signal: cCtrl.signal,
            headers: { 'User-Agent': USER_AGENT },
          });
          if (!r.ok) return null;
          const d = (await r.json()) as { candidates?: ArcGisBizCandidate[] };
          const cand = d.candidates?.[0];
          if (!cand) return null;
          const name = (cand.attributes?.PlaceName || s.text!.split(',')[0] || '').trim();
          const cLat = cand.location?.y;
          const cLng = cand.location?.x;
          if (!name || name.length < 2 || typeof cLat !== 'number' || typeof cLng !== 'number') return null;

          const dist = haversineMeters(params.lat, params.lng, cLat, cLng);
          if (dist > params.radiusMeters * 1.15) return null;

          const formattedPhone = formatIndonesianPhone(cand.attributes?.Phone);
          const rawWebsite = (cand.attributes?.URL || '').trim();
          const website =
            rawWebsite && /^https?:\/\//i.test(rawWebsite)
              ? rawWebsite
              : rawWebsite
                ? `https://${rawWebsite}`
                : null;
          const addr =
            (cand.attributes?.Place_addr || cand.attributes?.Match_addr || '').trim() ||
            'Tercatat di Peta Indonesia';
          const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${name} ${cLat.toFixed(5)},${cLng.toFixed(5)}`
          )}`;

          return {
            id: `arcsug-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${cLat.toFixed(5)}-${cLng.toFixed(5)}`,
            name,
            category: cand.attributes?.Type || params.keyword,
            address: addr,
            lat: Number(cLat.toFixed(6)),
            lng: Number(cLng.toFixed(6)),
            rating: null,
            reviewCount: 0,
            priceLevel: null,
            openingHoursText: null,
            is24Hours: false,
            closesLate: false,
            googleMapsUrl: mapsUrl,
            source: 'osm_overpass' as const,
            phone: formattedPhone.phone,
            whatsappUrl: formattedPhone.whatsappUrl,
            email: null,
            website,
            instagramUrl: null,
            contactEnriched: Boolean(formattedPhone.phone || website),
            isPermanentlyClosed: false,
          } satisfies RawCompetitor;
        } catch {
          return null;
        } finally {
          clearTimeout(cTimer);
        }
      })
    );
    resolved.push(...batchResults);
  }

  return resolved.filter((x): x is RawCompetitor => x !== null);
}

export async function collectCompetitorsEdge(opts: {
  query: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  category: BusinessCategoryConfig;
  mode: DataSourceMode;
  includeSimilarProducts?: boolean;
  googlePlacesApiKey?: string;
  serpApiKey?: string;
  maxResults?: number;
  onProgress?: (message: string, detail?: string) => void;
}): Promise<EdgeCollectResult> {
  const includeSimilar = opts.includeSimilarProducts !== false;
  const hasCustomSpecific =
    opts.category.id === 'custom' ||
    opts.query.trim().toLowerCase() !== opts.category.primarySearchQuery.toLowerCase();
  const queries = buildSimilaritySearchQueries(
    opts.category,
    hasCustomSpecific ? opts.query : undefined,
    'deep',
    includeSimilar
  );
  const notes: string[] = [];

  // 1. BYOK Google Places API (if supplied in Settings modal)
  if ((opts.mode === 'google_places_api' || opts.mode === 'auto') && opts.googlePlacesApiKey?.trim()) {
    opts.onProgress?.('Memindai Google Places API (BYOK)...', queries.join(' + '));
    const lists = await Promise.all(
      queries.slice(0, 2).map((q) =>
        queryGooglePlacesNew({
          query: q,
          lat: opts.lat,
          lng: opts.lng,
          radiusMeters: opts.radiusMeters,
          apiKey: opts.googlePlacesApiKey!.trim(),
        }).catch(() => [] as RawCompetitor[])
      )
    );
    const merged = dedupeRawCompetitors(lists.flat());
    if (merged.length > 0) {
      return {
        competitors: merged.slice(0, opts.maxResults || 60),
        primarySource: 'google_places_api',
        primarySourceLabel: 'Google Places API (Live)',
        queriesUsed: queries,
        totalRawFound: merged.length,
        notes,
        usedFallback: false,
      };
    }
  }

  // 2. BYOK SerpApi Google Maps (if supplied)
  if ((opts.mode === 'serpapi' || opts.mode === 'auto') && opts.serpApiKey?.trim()) {
    opts.onProgress?.('Memindai SerpApi Google Maps (BYOK)...', queries.join(' + '));
    const list = await querySerpApiGoogleMaps({
      query: queries[0],
      lat: opts.lat,
      lng: opts.lng,
      apiKey: opts.serpApiKey.trim(),
    }).catch(() => [] as RawCompetitor[]);
    if (list.length > 0) {
      return {
        competitors: list.slice(0, opts.maxResults || 60),
        primarySource: 'serpapi',
        primarySourceLabel: 'SerpApi Google Maps (Live)',
        queriesUsed: queries,
        totalRawFound: list.length,
        notes,
        usedFallback: false,
      };
    }
  }

  // 3. Default Zero-API-Key Cloudflare Edge Engine:
  //    - For custom keywords (e.g. "pecel lele"): use ArcGIS Suggest + magicKey resolution for razor-sharp exact business hits
  //      (keeping subrequests well under Cloudflare's 50 limit) + targeted category scan (never dumping generic "Food"/bakery noise!)
  //    - For preset categories: use ArcGIS World POI category buckets + OSM Overpass
  opts.onProgress?.(
    `Memindai bisnis "${queries[0]}" via ArcGIS POI & Geospasial Indonesia...`,
    `Radius ${(opts.radiusMeters / 1000).toFixed(1).replace('.', ',')} km · ${
      includeSimilar ? 'Termasuk produk serupa' : 'Mode Ketat (langsung saja)'
    }`
  );

  const arcCats = ARCGIS_CATEGORY_MAP[opts.category.id] || [];
  const tasks: Array<Promise<RawCompetitor[]>> = [];

  if (hasCustomSpecific) {
    // High-precision keyword lookup via ArcGIS Suggest (resolves real Indonesian shops like "Pecel Lele Vandira" w/ phone!)
    tasks.push(
      queryArcGisSuggestPlaces({
        keyword: queries[0],
        lat: opts.lat,
        lng: opts.lng,
        radiusMeters: opts.radiusMeters,
        maxResolve: includeSimilar ? 12 : 15,
      })
    );

    // If user enabled similar products and cluster expanded a secondary query (e.g. "ayam penyet lamongan"), resolve top 8 too
    if (includeSimilar && queries.length > 1) {
      tasks.push(
        queryArcGisSuggestPlaces({
          keyword: queries[1],
          lat: opts.lat,
          lng: opts.lng,
          radiusMeters: opts.radiusMeters,
          maxResolve: 8,
        })
      );
    }

    // Pull ONLY the primary category bucket (avoid generic 'Food' bucket that mixes bakeries/bars into narrow kuliner queries)
    if (arcCats.length > 0) {
      const narrowCat =
        opts.category.id === 'warung_makan' ? 'Indonesian Food,Restaurant' : arcCats[0];
      tasks.push(
        queryArcGisPlaces({
          category: narrowCat,
          lat: opts.lat,
          lng: opts.lng,
          radiusMeters: opts.radiusMeters,
          maxLocations: 50,
        })
      );
    }
  } else {
    // Preset category scan: pull ArcGIS category buckets + OSM Overpass in parallel
    for (const catStr of arcCats.slice(0, 2)) {
      tasks.push(
        queryArcGisPlaces({
          category: catStr,
          lat: opts.lat,
          lng: opts.lng,
          radiusMeters: opts.radiusMeters,
          maxLocations: 50,
        })
      );
    }
    tasks.push(
      queryOsmCompetitors(opts.category, opts.lat, opts.lng, opts.radiusMeters).catch(
        () => [] as RawCompetitor[]
      )
    );
  }

  const settled = await Promise.all(tasks);
  const merged = dedupeRawCompetitors(settled.flat());

  // Prioritize exact keyword hits ahead of close substitutes
  if (hasCustomSpecific) {
    const tokens = opts.query
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    if (tokens.length > 0) {
      merged.sort((a, b) => {
        const aHit = tokens.every((tk) => a.name.toLowerCase().includes(tk))
          ? 0
          : tokens.some((tk) => a.name.toLowerCase().includes(tk))
            ? 1
            : 2;
        const bHit = tokens.every((tk) => b.name.toLowerCase().includes(tk))
          ? 0
          : tokens.some((tk) => b.name.toLowerCase().includes(tk))
            ? 1
            : 2;
        if (aHit !== bHit) return aHit - bHit;
        return haversineMeters(opts.lat, opts.lng, a.lat, a.lng) - haversineMeters(opts.lat, opts.lng, b.lat, b.lng);
      });
    }
  }

  if (!includeSimilar) {
    notes.push(
      'Mode Ketat aktif: hanya pesaing langsung yang cocok dengan kata kunci/kategori Anda yang dihitung (produk serupa/substitusi dikecualikan).'
    );
  }
  notes.push(
    'Mode Cloudflare Edge Live (ArcGIS World POI + Suggest + OpenStreetMap): data bisnis, alamat, jarak & nomor telepon dipindai real-time tanpa biaya API. Untuk menarik rating/ulasan Google Maps langsung, masukkan kunci Google Places API / SerpApi di menu Sumber Data.'
  );

  return {
    competitors: merged.slice(0, opts.maxResults || 60),
    primarySource: 'osm_overpass',
    primarySourceLabel: 'ArcGIS POI & Geospasial Live (Cloudflare Edge)',
    queriesUsed: queries,
    totalRawFound: merged.length,
    notes,
    usedFallback: false,
  };
}

export async function scanMultiSectorCompetitorsEdge(opts: {
  categories: BusinessCategoryConfig[];
  lat: number;
  lng: number;
  radiusMeters: number;
  mode: DataSourceMode;
  googlePlacesApiKey?: string;
  serpApiKey?: string;
  onProgress?: (completed: number, total: number, categoryLabel: string) => void;
}): Promise<{
  byCategoryId: Record<string, RawCompetitor[]>;
  primarySourceLabel: string;
  totalRawFound: number;
  notes: string[];
}> {
  const byCategoryId: Record<string, RawCompetitor[]> = {};
  let totalRawFound = 0;
  let completed = 0;
  let sourceLabel = 'ArcGIS POI Live 12 Sektor (Cloudflare Edge)';
  const total = opts.categories.length;

  // Run in batches of 4 to stay fast (~2-3s total!) and respect Cloudflare subrequest limits cleanly
  for (let i = 0; i < opts.categories.length; i += 4) {
    const batch = opts.categories.slice(i, i + 4);
    const settled = await Promise.all(
      batch.map(async (cat) => {
        if ((opts.mode === 'google_places_api' || opts.mode === 'auto') && opts.googlePlacesApiKey?.trim()) {
          const gp = await queryGooglePlacesNew({
            query: cat.primarySearchQuery,
            lat: opts.lat,
            lng: opts.lng,
            radiusMeters: opts.radiusMeters,
            apiKey: opts.googlePlacesApiKey.trim(),
          }).catch(() => [] as RawCompetitor[]);
          if (gp.length > 0) {
            sourceLabel = 'Google Places API Live (12 Sektor)';
            return { cat, list: gp };
          }
        }
        const arcCat = (ARCGIS_CATEGORY_MAP[cat.id] || [cat.primarySearchQuery])[0];
        const list = await queryArcGisPlaces({
          category: arcCat,
          lat: opts.lat,
          lng: opts.lng,
          radiusMeters: opts.radiusMeters,
          maxLocations: 45,
        });
        return { cat, list: dedupeRawCompetitors(list) };
      })
    );

    for (const item of settled) {
      byCategoryId[item.cat.id] = item.list;
      totalRawFound += item.list.length;
      completed += 1;
      opts.onProgress?.(completed, total, item.cat.shortLabel);
    }
  }

  return {
    byCategoryId,
    primarySourceLabel: sourceLabel,
    totalRawFound,
    notes: [
      'Sensus 12 sektor UMKM dipindai secara real-time di Cloudflare Edge menggunakan ArcGIS World POI (tanpa biaya API).',
    ],
  };
}

export async function enrichContactFromUrlEdge(
  websiteOrMapsUrl: string,
  name: string
): Promise<CompetitorContactInfo> {
  // If a real non-Google website URL is passed, extract public phone/WA/email/Instagram via fetch
  if (websiteOrMapsUrl && /^https?:\/\//i.test(websiteOrMapsUrl) && !/google\.com\/maps/i.test(websiteOrMapsUrl)) {
    const extracted = await extractPublicContactsFromWebsite(websiteOrMapsUrl);
    return {
      phone: extracted.phone,
      whatsappUrl: extracted.whatsappUrl,
      email: extracted.email,
      website: websiteOrMapsUrl,
      instagramUrl: extracted.instagramUrl,
      contactEnriched: true,
      contactNote:
        extracted.phone || extracted.email || extracted.instagramUrl
          ? 'Kontak diekstrak dari situs publik bisnis.'
          : 'Tidak ditemukan nomor/email publik tambahan pada halaman utama situs.',
    };
  }

  return {
    phone: null,
    whatsappUrl: null,
    email: null,
    website: null,
    instagramUrl: null,
    contactEnriched: true,
    contactNote: `Kontak telepon dasar ${name} ditarik otomatis saat pindai awal. Untuk scrap detail halaman Google Maps, gunakan mode lokal atau Google Places API Key di menu Sumber Data.`,
  };
}

export function buildEdgeReviewsUnavailableNote(name: string): {
  reviews: GoogleMapsReview[];
  note: string;
} {
  return {
    reviews: [],
    note: `Penarikan teks ulasan langsung dari halaman Google Maps (${name}) membutuhkan browser lokal Chromium atau kunci SerpApi/Google Places API di menu Sumber Data.`,
  };
}
