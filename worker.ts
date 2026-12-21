import { BUSINESS_CATEGORIES, getCategoryById } from './lokameter-api/shared/categories.ts';
import { analyzeReviewsCollection } from './lokameter-api/shared/reviewAnalyzer.ts';
import type {
  AreaReviewAuditResponse,
  AssessmentResult,
  DataSourceMode,
  GoogleMapsReview,
  OpportunityDiscoveryResult,
  PriceTier,
  StreamProgressEvent,
} from './lokameter-api/shared/types.ts';
import { collectAnchorPOIs } from './lokameter-api/server/anchorCollector.ts';
import { assessWithReview } from './lokameter-api/shared/reviewCandidates.ts';
import { collectCompetitors, scanMultiSectorCompetitors } from './lokameter-api/edgeGoogleMaps.ts';
import { parseSearchKeyword } from './lokameter-api/shared/productSimilarity.ts';
import { buildOpportunityDiscovery, verifyLeadingSectors } from './lokameter-api/server/opportunityEngine.ts';
import {
  reverseGeocodeIndonesiaEdge,
  searchIndonesianLocationsEdge,
} from './lokameter-api/edgeGeocoder.ts';
import {
  buildEdgeReviewsUnavailableNote,
  enrichContactFromUrlEdge,
} from './lokameter-api/edgeCollector.ts';
import {
  buildAssessmentXlsxEdge,
  buildDiscoveryXlsxEdge,
} from './lokameter-api/xlsxBuilder.ts';

interface Env {
  ASSETS: {
    fetch(request: Request | string): Promise<Response>;
  };
  GOOGLE_PLACES_API_KEY?: string;
  SERPAPI_API_KEY?: string;
  BROWSER: BrowserRun;
}

const VALID_PRICE_TIERS = new Set<PriceTier>(['ekonomis', 'menengah', 'premium']);
const VALID_DATA_MODES = new Set<DataSourceMode>([
  'auto',
  'google_maps_scrape',
  'google_places_api',
  'serpapi',
  'osm_overpass',
]);

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function optionalFiniteNumber(val: unknown, min: number, max: number): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return undefined;
  return n;
}

function createSseResponse(
  handler: (sendEvent: (event: string, data: unknown) => Promise<void>) => Promise<void>
): Response {
  const encoder = new TextEncoder();
  let cancelled = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = async (event: string, data: unknown): Promise<void> => {
        if (cancelled) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          cancelled = true;
        }
      };

      // SSE comments keep idle connections active during long browser operations.
      const heartbeat = setInterval(() => {
        if (!cancelled) controller.enqueue(encoder.encode(': keep-alive\n\n'));
      }, 10000);
      try {
        await handler(sendEvent);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Terjadi kesalahan pada server analisis.';
        await sendEvent('error', { error: message });
      } finally {
        clearInterval(heartbeat);
        if (!cancelled) {
          cancelled = true;
          try {
            controller.close();
          } catch {
            // Already closed
          }
        }
      }
    },
    cancel() {
      cancelled = true;
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.json().catch(() => null);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Body JSON tidak valid.');
  }
  return raw as Record<string, unknown>;
}

async function executeAssessmentPipelineEdge(
  body: Record<string, unknown>,
  env: Env,
  emitProgress: (evt: StreamProgressEvent) => Promise<void>
): Promise<AssessmentResult> {
  const startedAt = Date.now();
  const businessCategoryId = String(body.businessCategoryId || 'coffee_shop').trim();
  if (!businessCategoryId) throw new Error('Kategori bisnis wajib dipilih.');

  const category = getCategoryById(businessCategoryId);
  const customKeyword =
    typeof body.customKeyword === 'string' ? body.customKeyword.trim().slice(0, 80) : undefined;
  const includeSimilarProducts =
    typeof body.includeSimilarProducts === 'boolean' ? body.includeSimilarProducts : true;
  const locationQuery =
    typeof body.locationQuery === 'string' ? body.locationQuery.trim().slice(0, 200) : '';
  const radiusMeters = Math.round(clampNumber(body.radiusMeters, 200, 25000, 1000));
  const rawTier = String(body.targetPriceTier || 'menengah') as PriceTier;
  const targetPriceTier: PriceTier = VALID_PRICE_TIERS.has(rawTier) ? rawTier : 'menengah';
  const monthlyRentBudgetIdr = optionalFiniteNumber(body.monthlyRentBudgetIdr, 0, 10_000_000_000);
  const rawMode = String(body.dataSourceMode || 'auto') as DataSourceMode;
  const dataSourceMode: DataSourceMode = VALID_DATA_MODES.has(rawMode) ? rawMode : 'auto';
  const googlePlacesApiKey =
    (typeof body.googlePlacesApiKey === 'string' && body.googlePlacesApiKey.trim()) ||
    env.GOOGLE_PLACES_API_KEY ||
    undefined;
  const serpApiKey =
    (typeof body.serpApiKey === 'string' && body.serpApiKey.trim()) ||
    env.SERPAPI_API_KEY ||
    undefined;
  const maxResults = Math.round(clampNumber(body.maxResults, 10, 80, 50));

  const { query } = parseSearchKeyword(customKeyword);
  const searchKeyword = query || (category.id === 'custom' ? 'usaha' : category.primarySearchQuery);

  let lat = optionalFiniteNumber(body.lat, -12, 7);
  let lng = optionalFiniteNumber(body.lng, 94, 142);
  let displayName = locationQuery;

  await emitProgress({
    step: 1,
    totalSteps: 4,
    stage: 'geocoding',
    message: 'Memverifikasi koordinat dan zona geografis target...',
    detail:
      displayName ||
      (lat !== undefined && lng !== undefined ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : ''),
  });

  if (lat === undefined || lng === undefined) {
    if (!displayName) {
      throw new Error('Mohon masukkan nama lokasi/alamat atau pilih titik di peta.');
    }
    const matches = await searchIndonesianLocationsEdge(displayName, 1);
    if (matches.length === 0) {
      throw new Error(
        `Lokasi "${displayName}" tidak ditemukan di peta Indonesia. Coba sertakan nama kelurahan/kecamatan atau tempel link Google Maps.`
      );
    }
    lat = matches[0].lat;
    lng = matches[0].lng;
    displayName = matches[0].displayName;
  } else if (!displayName || displayName.startsWith('Koordinat ')) {
    displayName = await reverseGeocodeIndonesiaEdge(lat, lng);
  }

  await emitProgress({
    step: 2,
    totalSteps: 4,
    stage: 'scraping',
    message: `Memindai pesaing "${searchKeyword}" dari data geospasial & direktori bisnis...`,
    detail: `Radius ${radiusMeters}m sekitar ${displayName.split(',')[0]}`,
  });

  const [competitorOutcome, anchorOutcome] = await Promise.all([
    collectCompetitors({
      binding: env.BROWSER,
      customQuery: Boolean(query),
      query: searchKeyword,
      lat,
      lng,
      radiusMeters,
      category,
      mode: dataSourceMode,
      includeSimilarProducts,
      googlePlacesApiKey,
      serpApiKey,
      maxResults,
      onProgress: (message, detail) => {
        void emitProgress({
          step: 2,
          totalSteps: 4,
          stage: 'scraping',
          message,
          detail,
        });
      },
    }),
    collectAnchorPOIs(lat, lng, radiusMeters, category),
  ]);

  await emitProgress({
    step: 3,
    totalSteps: 4,
    stage: 'anchors',
    message: `Memetakan ${anchorOutcome.anchors.length} titik generator trafik (kampus, stasiun, kantor, pasar)...`,
    detail: `${competitorOutcome.totalRawFound} listing mentah ditemukan dari ${competitorOutcome.primarySourceLabel}`,
  });

  await emitProgress({
    step: 4,
    totalSteps: 4,
    stage: 'scoring',
    message:
      'Menghitung Indeks Kanibalisasi Pasar, Model Gravitasi Huff & rekomendasi titik optimal...',
    detail: 'Evaluasi 6 parameter lokasi UMKM',
  });

  return assessWithReview({
    businessCategory: category,
    customKeyword,
    includeSimilarProducts,
    locationQuery: locationQuery || displayName,
    locationDisplayName: displayName,
    lat,
    lng,
    radiusMeters,
    targetPriceTier,
    monthlyRentBudgetIdr,
    rawCompetitors: competitorOutcome.competitors,
    anchors: anchorOutcome.anchors,
    anchorFetchUnavailable: anchorOutcome.fetchUnavailable,
    provenance: {
      requestedMode: dataSourceMode,
      scanStatus: competitorOutcome.scanStatus,
      report: competitorOutcome.report,
      primarySource: competitorOutcome.primarySource,
      primarySourceLabel: competitorOutcome.primarySourceLabel,
      anchorSourceLabel: anchorOutcome.sourceLabel,
      searchQueryUsed:
        competitorOutcome.queriesUsed?.length
          ? competitorOutcome.queriesUsed.join(' + ')
          : searchKeyword,
      scrapedAtIso: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      totalRawFound: competitorOutcome.totalRawFound,
      notes: competitorOutcome.notes,
      usedFallback: competitorOutcome.usedFallback,
    },
  });
}

async function handleApiRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204 });
  }

  // 1. Health check
  if (path === '/api/health' && method === 'GET') {
    return jsonResponse({
      ok: true,
      service: 'LokaMeter Location Intelligence API (Cloudflare Edge)',
      runtime: 'cloudflare-workers',
      distReady: true,
      chromiumAvailable: Boolean(env.BROWSER),
      browserRenderingAvailable: Boolean(env.BROWSER),
      hasServerGoogleKey: Boolean(env.GOOGLE_PLACES_API_KEY),
      hasServerSerpKey: Boolean(env.SERPAPI_API_KEY),
    });
  }

  // 2. Categories catalog
  if (path === '/api/categories' && method === 'GET') {
    return jsonResponse({ categories: BUSINESS_CATEGORIES });
  }

  // 3. Geocode Indonesia
  if (path === '/api/geocode' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 2) return jsonResponse({ results: [] });
    try {
      const results = await searchIndonesianLocationsEdge(q, 6);
      return jsonResponse({ results });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal mencari lokasi.' },
        500
      );
    }
  }

  // 4. Reverse geocode Indonesia
  if (path === '/api/reverse-geocode' && method === 'GET') {
    const lat = Number(url.searchParams.get('lat'));
    const lng = Number(url.searchParams.get('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return jsonResponse({ error: 'Koordinat tidak valid.' }, 400);
    }
    const displayName = await reverseGeocodeIndonesiaEdge(lat, lng);
    return jsonResponse({ displayName });
  }

  // 5. Competitor reviews (BYOK / graceful Edge notice)
  if (path === '/api/competitor-reviews' && method === 'GET') {
    const targetUrl = (url.searchParams.get('url') || '').trim();
    const name = (url.searchParams.get('name') || 'Kompetitor').trim();
    if (!targetUrl) return jsonResponse({ error: 'URL Google Maps wajib diisi.' }, 400);
    const data = buildEdgeReviewsUnavailableNote(name);
    const intelligence = analyzeReviewsCollection([]);
    return jsonResponse({ ...data, intelligence });
  }

  // 6. Single competitor contact enrichment
  if (path === '/api/competitor-contact' && method === 'GET') {
    const targetUrl = (url.searchParams.get('url') || '').trim();
    const name = (url.searchParams.get('name') || 'Kompetitor').trim();
    if (!targetUrl) return jsonResponse({ error: 'URL wajib diisi.' }, 400);
    try {
      const contact = await enrichContactFromUrlEdge(targetUrl, name);
      return jsonResponse(contact);
    } catch (err) {
      return jsonResponse(
        {
          phone: null,
          whatsappUrl: null,
          email: null,
          website: null,
          instagramUrl: null,
          contactEnriched: true,
          contactNote: err instanceof Error ? err.message : 'Gagal memuat kontak bisnis.',
        },
        500
      );
    }
  }

  // 7. Batch contact enrichment SSE
  if (path === '/api/enrich-contacts-stream' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await parseJsonBody(request);
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : 'JSON tidak valid.' }, 400);
    }
    const rawTargets = Array.isArray(body.targets) ? body.targets : [];
    const targets = rawTargets
      .filter(
        (t): t is { id: string; name: string; googleMapsUrl: string; website?: string } =>
          Boolean(t) &&
          typeof t === 'object' &&
          typeof (t as { id?: unknown }).id === 'string' &&
          typeof (t as { name?: unknown }).name === 'string' &&
          typeof (t as { googleMapsUrl?: unknown }).googleMapsUrl === 'string'
      )
      .slice(0, 30);

    if (targets.length === 0) {
      return jsonResponse({ error: 'Daftar target kontak kosong.' }, 400);
    }

    return createSseResponse(async (sendEvent) => {
      let completed = 0;
      for (const target of targets) {
        const contact = await enrichContactFromUrlEdge(
          target.website || target.googleMapsUrl,
          target.name
        );
        completed += 1;
        await sendEvent('contact', {
          id: target.id,
          contact,
          completed,
          total: targets.length,
        });
      }
      await sendEvent('done', { total: targets.length });
    });
  }

  // 8. Top competitor reviews audit
  if (path === '/api/audit-top-reviews' && method === 'POST') {
    try {
      const body = await parseJsonBody(request);
      const rawComps = Array.isArray(body.competitors) ? body.competitors : [];
      const targets = rawComps.slice(0, 4) as Array<{
        id: string;
        name: string;
        rating: number | null;
        reviewCount: number;
        distanceMeters: number;
        googleMapsUrl: string;
      }>;
      if (targets.length === 0) {
        return jsonResponse({ error: 'Daftar kompetitor kosong.' }, 400);
      }

      const audited: AreaReviewAuditResponse['competitorsAudited'] = targets.map((c) => {
        const info = buildEdgeReviewsUnavailableNote(c.name || 'Kompetitor');
        return {
          id: String(c.id || ''),
          name: String(c.name || 'Kompetitor'),
          rating: typeof c.rating === 'number' ? c.rating : null,
          reviewCount: Number(c.reviewCount || 0),
          distanceMeters: Number(c.distanceMeters || 0),
          fetchedReviewCount: 0,
          note: info.note,
        };
      });

      const report = analyzeReviewsCollection(
        [] as Array<{ review: GoogleMapsReview; competitorName: string }>
      );
      const payload: AreaReviewAuditResponse = {
        competitorsAudited: audited,
        report,
      };
      return jsonResponse(payload);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal mengaudit ulasan kompetitor.' },
        400
      );
    }
  }

  // 9. Standard JSON location assessment
  if (path === '/api/assess' && method === 'POST') {
    try {
      const body = await parseJsonBody(request);
      const result = await executeAssessmentPipelineEdge(body, env, async () => {});
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal menjalankan analisis lokasi.' },
        400
      );
    }
  }

  // 10. Streaming SSE location assessment
  if (path === '/api/assess-stream' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await parseJsonBody(request);
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : 'JSON tidak valid.' }, 400);
    }

    return createSseResponse(async (sendEvent) => {
      const result = await executeAssessmentPipelineEdge(body, env, async (evt) => {
        await sendEvent('progress', evt);
      });
      await sendEvent('result', result);
    });
  }

  // 11. Streaming SSE 12-Sector Opportunity Discovery
  if (path === '/api/discover-opportunities-stream' && method === 'POST') {
    let body: Record<string, unknown>;
    try {
      body = await parseJsonBody(request);
    } catch (err) {
      return jsonResponse({ error: err instanceof Error ? err.message : 'JSON tidak valid.' }, 400);
    }

    return createSseResponse(async (sendEvent) => {
      const startedAt = Date.now();
      const presetCategories = BUSINESS_CATEGORIES.filter((c) => c.id !== 'custom');
      const locationQuery =
        typeof body.locationQuery === 'string' ? body.locationQuery.trim().slice(0, 200) : '';
      const radiusMeters = Math.round(clampNumber(body.radiusMeters, 200, 25000, 1000));
      const monthlyRentBudgetIdr = optionalFiniteNumber(
        body.monthlyRentBudgetIdr,
        0,
        10_000_000_000
      );
      const rawMode = String(body.dataSourceMode || 'auto') as DataSourceMode;
      const dataSourceMode: DataSourceMode = VALID_DATA_MODES.has(rawMode) ? rawMode : 'auto';
      const googlePlacesApiKey =
        (typeof body.googlePlacesApiKey === 'string' && body.googlePlacesApiKey.trim()) ||
        env.GOOGLE_PLACES_API_KEY ||
        undefined;
      const serpApiKey =
        (typeof body.serpApiKey === 'string' && body.serpApiKey.trim()) ||
        env.SERPAPI_API_KEY ||
        undefined;

      let lat = optionalFiniteNumber(body.lat, -12, 7);
      let lng = optionalFiniteNumber(body.lng, 94, 142);
      let displayName = locationQuery;

      await sendEvent('progress', {
        step: 1,
        totalSteps: 4,
        stage: 'geocoding',
        message: 'Memverifikasi titik lokasi & radius cakupan wilayah...',
        detail:
          displayName ||
          (lat !== undefined && lng !== undefined ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : ''),
      });

      if (lat === undefined || lng === undefined) {
        if (!displayName) {
          throw new Error('Mohon masukkan nama jalan/area/kota terlebih dahulu.');
        }
        const matches = await searchIndonesianLocationsEdge(displayName, 1);
        if (matches.length === 0) {
          throw new Error(
            `Lokasi "${displayName}" tidak ditemukan di peta Indonesia. Coba sertakan kelurahan/kecamatan atau tempel link Google Maps.`
          );
        }
        lat = matches[0].lat;
        lng = matches[0].lng;
        displayName = matches[0].displayName;
      } else if (!displayName || displayName.startsWith('Koordinat ')) {
        displayName = await reverseGeocodeIndonesiaEdge(lat, lng);
      }

      await sendEvent('progress', {
        step: 2,
        totalSteps: 4,
        stage: 'census',
        message: `Memindai sensus 12 sektor UMKM sekitar ${displayName.split(',')[0]}...`,
        detail: `0 / ${presetCategories.length} sektor selesai`,
      });

      const [census, anchorOutcome] = await Promise.all([
        scanMultiSectorCompetitors({
          binding: env.BROWSER,
          categories: presetCategories,
          lat,
          lng,
          radiusMeters,
          mode: dataSourceMode,
          googlePlacesApiKey,
          serpApiKey,
          onProgress: (completed, total, label) => {
            void sendEvent('progress', {
              step: 2,
              totalSteps: 4,
              stage: 'census',
              message: `Memindai 12 sektor UMKM (${completed}/${total}: ${label})...`,
              detail: `Radius ${(radiusMeters / 1000).toFixed(1).replace('.', ',')} km`,
            });
          },
        }),
        collectAnchorPOIs(lat, lng, radiusMeters),
      ]);

      await sendEvent('progress', {
        step: 3,
        totalSteps: 4,
        stage: 'dna',
        message: `Menganalisis DNA wilayah (${anchorOutcome.anchors.length} titik anchor) & kekosongan pasar...`,
        detail: `${census.totalRawFound} bisnis lintas sektor terdata`,
      });

      await sendEvent('progress', {
        step: 4,
        totalSteps: 4,
        stage: 'scoring',
        message: 'Menyusun peringkat 12 potensi usaha ideal, deep analysis & proyeksi BEP...',
        detail: '100% algoritma deterministik tanpa AI',
      });

      const discoveryInput = {
        primarySource: census.primarySource, sectorStatus: census.sectorStatus,
        locationQuery: locationQuery || displayName,
        locationDisplayName: displayName,
        lat,
        lng,
        radiusMeters,
        monthlyRentBudgetIdr,
        byCategoryId: census.byCategoryId,
        anchors: anchorOutcome.anchors,
        anchorFetchUnavailable: anchorOutcome.fetchUnavailable,
        primarySourceLabel: census.primarySourceLabel,
        anchorSourceLabel: anchorOutcome.sourceLabel,
        durationMs: Date.now() - startedAt,
        notes: census.notes,
      };
      const paid = census.primarySource === 'serpapi' || census.primarySource === 'google_places_api';
      const verify = body.verifyTop === true && (!paid || body.allowPaidChecks === true);
      const discoveryResult = verify ? await verifyLeadingSectors(discoveryInput, async (item, position) => {
        const category = getCategoryById(item.categoryId);
        await sendEvent('progress', { step: 4, totalSteps: 4, stage: 'scoring',
          message: 'Memeriksa ulang ' + category.shortLabel + ' (' + position + '/3)' });
        return collectCompetitors({ binding: env.BROWSER, category, lat: discoveryInput.lat,
          lng: discoveryInput.lng, radiusMeters, query: category.primarySearchQuery,
          mode: census.primarySource, googlePlacesApiKey, serpApiKey, maxResults: 45 });
      }) : buildOpportunityDiscovery(discoveryInput);
      discoveryResult.provenance.durationMs = Date.now() - startedAt;

      await sendEvent('result', discoveryResult);
    });
  }

  // 12. Export Assessment Excel (.xlsx)
  if (path === '/api/export-excel' && method === 'POST') {
    try {
      const body = (await parseJsonBody(request)) as unknown as AssessmentResult;
      if (!body.businessCategoryId || !body.location || !Array.isArray(body.competitors)) {
        return jsonResponse({ error: 'Payload laporan tidak valid.' }, 400);
      }
      const bytes = buildAssessmentXlsxEdge(body);
      const safeSlug = `${body.businessCategoryId || 'umkm'}-${(body.location?.displayName || 'lokasi').split(',')[0]}`
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 56);
      return new Response(new Blob([bytes as BlobPart]), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="LokaMeter-${safeSlug}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal membuat file Excel.' },
        500
      );
    }
  }

  // 13. Export Opportunity Discovery Excel (.xlsx)
  if (path === '/api/export-discovery-excel' && method === 'POST') {
    try {
      const body = (await parseJsonBody(request)) as unknown as OpportunityDiscoveryResult;
      if (!body.location || !Array.isArray(body.opportunities)) {
        return jsonResponse({ error: 'Payload sensus 12 sektor tidak valid.' }, 400);
      }
      const bytes = buildDiscoveryXlsxEdge(body);
      const safeSlug = (body.location?.displayName || 'lokasi')
        .split(',')[0]
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);
      return new Response(new Blob([bytes as BlobPart]), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="LokaMeter-Usaha-Ideal-${safeSlug}.xlsx"`,
          'Cache-Control': 'no-store',
        },
      });
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Gagal membuat file Excel.' },
        500
      );
    }
  }

  return jsonResponse({ error: `Endpoint API tidak ditemukan: ${path}` }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
};
