import { planGrid, placeKey, distinctPlaces } from './scanPlan.ts';
import { equivalentQuery } from '../shared/productSimilarity.ts';
import type { ScanPass, ScanReport } from '../shared/types.ts';
import type { ScanStatus } from '../shared/types.ts';
import { launch } from '@cloudflare/playwright';
import type {
  BusinessCategoryConfig,
  CompetitorContactInfo,
  DataSourceMode,
  GeocodeSuggestion,
  GoogleMapsReview,
  RawCompetitor,
} from '../shared/types.ts';
import { destinationPoint, haversineMeters, radiusToGoogleMapsZoom } from './geo.ts';
import { fetchOverpassJson } from './anchorCollector.ts';
import { buildSimilaritySearchQueries } from '../shared/productSimilarity.ts';
import {
  extractPhoneFromText,
  extractPublicContactsFromWebsite,
  formatIndonesianPhone,
} from './contactExtractor.ts';

const emptyResults = /tidak (?:dapat )?menemukan hasil|tidak ada hasil|no results found|couldn.t find any results/i;

export interface ScrapeResult {
  scanStatus: ScanStatus;
  competitors: RawCompetitor[];
  primarySource: 'google_maps_scrape' | 'google_places_api' | 'serpapi' | 'osm_overpass';
  primarySourceLabel: string;
  queriesUsed?: string[];
  report?: ScanReport;
  totalRawFound: number;
  notes: string[];
  usedFallback: boolean;
}

export interface CollectOptions {
  binding?: BrowserRun;
  query: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  category: BusinessCategoryConfig;
  mode: DataSourceMode;
  includeSimilarProducts?: boolean;
  customQuery?: boolean;
  googlePlacesApiKey?: string;
  serpApiKey?: string;
  maxResults?: number;
  onProgress?: (message: string, detail?: string) => void;
}

function parseIndonesianNumber(raw: string): number {
  const cleaned = raw.trim().toLowerCase().replace(/[()]/g, '');
  if (!cleaned) return 0;

  // Handle "1,2 rb" or "1.2k"
  const rbMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(rb|ribu|k)/i);
  if (rbMatch) {
    const val = parseFloat(rbMatch[1].replace(',', '.'));
    return Math.round(val * 1000);
  }

  // Handle "1.245" (Indonesian thousand separator) vs "1,245"
  const digitsOnly = cleaned.replace(/[.,\s]/g, '');
  const n = parseInt(digitsOnly, 10);
  return Number.isFinite(n) ? n : 0;
}

function parsePriceLevel(text: string): 1 | 2 | 3 | 4 | null {
  if (!text) return null;
  if (/Rp\s*1–25|Rp\s*1-25|Rp\s*10|Rp\s*15|\bRp\b(?!\s*[5-9]\d|\s*\d{3})/i.test(text)) return 1;
  if (/Rp\s*25–50|Rp\s*25-50|Rp\s*50–75|Rp\s*50-75/i.test(text)) return 2;
  if (/Rp\s*75–100|Rp\s*100–200|Rp\s*100-200/i.test(text)) return 3;
  if (/Rp\s*200|Rp\s*250|Rp\s*500/i.test(text)) return 4;

  const dollarMatch = text.match(/(\${1,4})/);
  if (dollarMatch) {
    const len = dollarMatch[1].length;
    if (len >= 1 && len <= 4) return len as 1 | 2 | 3 | 4;
  }
  return null;
}

function detectHoursInfo(text: string): { is24Hours: boolean; closesLate: boolean; isOpenNow: boolean | null } {
  const lower = text.toLowerCase();
  const is24Hours = lower.includes('24 jam') || lower.includes('24 hours');
  const isOpenNow = lower.includes('buka') || lower.includes('open')
    ? true
    : lower.includes('tutup permanen') || lower.includes('tutup') || lower.includes('closed')
      ? false
      : null;

  let closesLate = is24Hours;
  const closeMatch = lower.match(/(?:tutup pukul|closes)\s*(\d{1,2})[.:](\d{2})/);
  if (closeMatch) {
    const hr = parseInt(closeMatch[1], 10);
    if (hr >= 22 || hr <= 4) {
      closesLate = true;
    }
  }
  return { is24Hours, closesLate, isOpenNow };
}

/**
 * 1. Official Google Places API (New) Connector (when user supplies GOOGLE_PLACES_API_KEY)
 */
async function collectFromGooglePlacesApi(
  opts: CollectOptions,
  apiKey: string
): Promise<RawCompetitor[]> {
  opts.onProgress?.('Mengambil data resmi dari Google Places API (New)...', `Query: "${opts.query}"`);
  const results: RawCompetitor[] = [];
  let pageToken: string | undefined;
  const maxPages = 3;

  for (let page = 0; page < maxPages; page++) {
    const body: Record<string, unknown> = {
      textQuery: opts.query,
      languageCode: 'id',
      regionCode: 'ID',
      maxResultCount: 20,
      locationBias: {
        circle: {
          center: { latitude: opts.lat, longitude: opts.lng },
          radius: Math.min(Math.max(opts.radiusMeters, 300), 50000),
        },
      },
    };
    if (pageToken) body.pageToken = pageToken;

    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location,places.rating,places.userRatingCount,places.priceLevel,places.primaryTypeDisplayName,places.regularOpeningHours,places.currentOpeningHours,places.businessStatus,places.googleMapsUri,places.websiteUri,places.nationalPhoneNumber,places.reviews,nextPageToken',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Google Places API error (${res.status}): ${errText.slice(0, 180)}`);
    }

    const json = (await res.json()) as {
      places?: Array<{
        id: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        location?: { latitude: number; longitude: number };
        rating?: number;
        userRatingCount?: number;
        priceLevel?: string;
        primaryTypeDisplayName?: { text?: string };
        currentOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
        regularOpeningHours?: { weekdayDescriptions?: string[] };
        businessStatus?: string;
        googleMapsUri?: string;
        websiteUri?: string;
        nationalPhoneNumber?: string;
        reviews?: Array<{
          name?: string;
          rating?: number;
          relativePublishTimeDescription?: string;
          text?: { text?: string };
          authorAttribution?: { displayName?: string };
        }>;
      }>;
      nextPageToken?: string;
    };

    const priceMap: Record<string, 1 | 2 | 3 | 4> = {
      PRICE_LEVEL_INEXPENSIVE: 1,
      PRICE_LEVEL_MODERATE: 2,
      PRICE_LEVEL_EXPENSIVE: 3,
      PRICE_LEVEL_VERY_EXPENSIVE: 4,
    };

    for (const p of json.places ?? []) {
      if (!p.location || !p.displayName?.text) continue;
      const hoursJoined = (p.regularOpeningHours?.weekdayDescriptions ?? []).join(' | ');
      const hoursInfo = detectHoursInfo(hoursJoined);

      const mappedReviews: GoogleMapsReview[] = (p.reviews ?? [])
        .filter((rv) => rv.text?.text)
        .slice(0, 6)
        .map((rv, idx) => ({
          id: rv.name || `${p.id}-rev-${idx}`,
          author: rv.authorAttribution?.displayName || 'Pengguna Google',
          rating: typeof rv.rating === 'number' ? rv.rating : null,
          relativeTime: rv.relativePublishTimeDescription || '',
          text: rv.text!.text!.trim(),
        }));

      const phoneFmt = formatIndonesianPhone(p.nationalPhoneNumber);
      const isClosedPerm = p.businessStatus === 'CLOSED_PERMANENTLY';
      results.push({
        id: p.id,
        name: p.displayName.text,
        category: p.primaryTypeDisplayName?.text || 'Kategori tidak tersedia',
        address: p.formattedAddress || 'Alamat tidak tercantum',
        lat: p.location.latitude,
        lng: p.location.longitude,
        rating: typeof p.rating === 'number' ? p.rating : null,
        reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
        reviewSnippet: mappedReviews[0]?.text ?? null,
        reviews: mappedReviews.length > 0 ? mappedReviews : undefined,
        priceLevel: p.priceLevel ? (priceMap[p.priceLevel] ?? null) : null,
        isOpenNow: isClosedPerm ? false : (p.currentOpeningHours?.openNow ?? hoursInfo.isOpenNow),
        isPermanentlyClosed: isClosedPerm,
        openingHoursText: isClosedPerm ? 'Tutup permanen' : (hoursJoined || null),
        closesLate: hoursInfo.closesLate,
        is24Hours: hoursInfo.is24Hours,
        phone: phoneFmt.phone,
        whatsappUrl: phoneFmt.whatsappUrl,
        email: null,
        website: p.websiteUri || null,
        instagramUrl: p.websiteUri?.includes('instagram.com') ? p.websiteUri : null,
        googleMapsUrl:
          p.googleMapsUri ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.displayName.text)}&query_place_id=${p.id}`,
        source: 'google_places_api',
      });
    }

    pageToken = json.nextPageToken;
    if (!pageToken || results.length >= (opts.maxResults ?? 45)) break;
    await new Promise((r) => setTimeout(r, 1200));
  }

  return results;
}

/**
 * 2. SerpApi Google Maps Engine Connector (when user supplies SERPAPI_API_KEY)
 */
async function collectFromSerpApi(opts: CollectOptions, apiKey: string): Promise<RawCompetitor[]> {
  opts.onProgress?.('Mengambil data Google Maps melalui SerpApi...', `Query: "${opts.query}"`);
  const zoom = radiusToGoogleMapsZoom(opts.radiusMeters);
  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google_maps');
  url.searchParams.set('q', opts.query);
  url.searchParams.set('ll', `@${opts.lat},${opts.lng},${zoom}z`);
  url.searchParams.set('hl', 'id');
  url.searchParams.set('gl', 'id');
  url.searchParams.set('type', 'search');
  url.searchParams.set('api_key', apiKey);

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`SerpApi error (${res.status})`);
  }
  const json = (await res.json()) as {
    local_results?: Array<{
      place_id?: string;
      title?: string;
      type?: string;
      address?: string;
      gps_coordinates?: { latitude: number; longitude: number };
      rating?: number;
      reviews?: number;
      price?: string;
      open_state?: string;
      phone?: string;
      website?: string;
    }>;
  };

  if ('error' in json) throw new Error('SerpApi tidak menyelesaikan pencarian.');
  return (json.local_results ?? [])
    .filter((r) => r.title && r.gps_coordinates)
    .map((r, idx) => {
      const hoursInfo = detectHoursInfo(r.open_state || '');
      const phoneFmt = formatIndonesianPhone(r.phone);
      return {
        id: r.place_id || placeKey(r.title!, r.gps_coordinates!.latitude, r.gps_coordinates!.longitude),
        name: r.title!,
        category: r.type || 'Kategori tidak tersedia',
        address: r.address || 'Alamat tidak tercantum',
        lat: r.gps_coordinates!.latitude,
        lng: r.gps_coordinates!.longitude,
        rating: typeof r.rating === 'number' ? r.rating : null,
        reviewCount: typeof r.reviews === 'number' ? r.reviews : 0,
        priceLevel: parsePriceLevel(r.price || ''),
        isOpenNow: hoursInfo.isOpenNow,
        openingHoursText: r.open_state || null,
        closesLate: hoursInfo.closesLate,
        is24Hours: hoursInfo.is24Hours,
        phone: phoneFmt.phone,
        whatsappUrl: phoneFmt.whatsappUrl,
        email: null,
        website: r.website || null,
        instagramUrl: r.website?.includes('instagram.com') ? r.website : null,
        googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${r.title} ${r.address || ''}`
        )}`,
        source: 'serpapi' as const,
      };
    });
}

/**
 * 3. Live Google Maps Scraper via Local Chromium / Playwright-Core
 * Does NOT bypass CAPTCHAs or anti-bot walls — gracefully reports and falls back if blocked.
 */
async function scrapeGoogleMapsLive(opts: CollectOptions): Promise<{
  competitors: RawCompetitor[];
  queriesUsed?: string[];
  report?: ScanReport;
  blockedReason?: string;
}> {
  const zoom = radiusToGoogleMapsZoom(opts.radiusMeters);
  const targetUrl = `https://www.google.com/maps/search/${encodeURIComponent(opts.query)}/@${opts.lat},${opts.lng},${zoom}z?hl=id&gl=id`;
  const maxResults = opts.maxResults ?? 40;

  opts.onProgress?.(
    'Membuka Google Maps & memindai daftar pesaing sekitar lokasi...',
    `Kata kunci: "${opts.query}" • Zoom ${zoom}x`
  );

  const browser = await launch(opts.binding!);

  try {
    const context = await browser.newContext({
      locale: 'id-ID',
      timezoneId: 'Asia/Jakarta',
      viewport: { width: 1366, height: 900 },
      geolocation: { latitude: opts.lat, longitude: opts.lng },
      permissions: ['geolocation'],
    });

    const page = await context.newPage();

    // Block heavy media/fonts to make scraping fast and lightweight


    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });

    // Check if Google redirected to CAPTCHA / sorry page — NEVER attempt to bypass
    const currentUrl = page.url();
    if (currentUrl.includes('/sorry/') || currentUrl.includes('consent.google.com')) {
      if (currentUrl.includes('consent.google.com')) {
        // Standard EU/regional cookie notice if ever shown (not a CAPTCHA)
        const acceptBtn = page.locator('button:has-text("Terima semua"), button:has-text("Accept all")').first();
        if (await acceptBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
          await acceptBtn.click();
          await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
        }
      }
      if (page.url().includes('/sorry/')) {
        return {
          competitors: [],
          blockedReason:
            'Google Maps menampilkan verifikasi keamanan otomatis. Sistem beralih ke sumber data alternatif tanpa melewati proteksi.',
        };
      }
    }

    // Wait for results feed or single place view
    const feedSelector = 'div[role="feed"]';
    const hasFeed = await page
      .waitForSelector(`${feedSelector}, a.hfpxzc`, { timeout: 14000 })
      .then(() => true)
      .catch(() => false);

    if (!hasFeed) {
      // Check if Google redirected directly to a single matching business or CAPTCHA
      const visibleText = await page.locator('body').innerText().catch(() => '');
      if (emptyResults.test(visibleText)) {
        return { competitors: [], queriesUsed: [opts.query] };
      }
      const pageContent = await page.content();
      if (/unusual traffic|captcha|recaptcha/i.test(pageContent)) {
        return {
          competitors: [],
          blockedReason: 'Google Maps membatasi akses otomatis sementara (CAPTCHA terdeteksi).',
        };
      }
      return { competitors: [], blockedReason: 'Daftar Google Maps tidak dapat dibaca.' };
    }

    // Scroll the Google Maps results sidebar to load more listings
    let prevCount = 0;
    let stagnantRounds = 0;
    const targetFetchCount = Math.max(maxResults, opts.category.id === 'barbershop' ? 100 : opts.radiusMeters >= 5000 ? 60 : 45);
    const maxRounds = opts.radiusMeters >= 5000 ? 14 : 11;
    for (let round = 0; round < maxRounds; round++) {
      const currentCount = await page.locator('a.hfpxzc').count();
      opts.onProgress?.(
        `Mengumpulkan data listing Google Maps (${currentCount} tempat ditemukan)...`,
        `Memindai hasil pencarian putaran ${round + 1}`
      );

      if (currentCount >= targetFetchCount) break;
      if (currentCount === prevCount) {
        stagnantRounds++;
        if (stagnantRounds >= (opts.category.id === 'barbershop' ? 3 : 2)) break;
      } else {
        stagnantRounds = 0;
      }
      prevCount = currentCount;

      const reachedEnd = await page
        .evaluate(() => {
          const feed = document.querySelector('div[role="feed"]');
          if (!feed) return true;
          const text = feed.textContent || '';
          if (
            text.includes('Anda telah mencapai akhir daftar') ||
            text.includes("You've reached the end of the list")
          ) {
            return true;
          }
          feed.scrollTop = feed.scrollHeight;
          return false;
        })
        .catch(() => true);

      if (reachedEnd) break;
      // Wait for the next batch instead of assuming the feed loads in one second.
      await page.locator('a.hfpxzc').nth(currentCount)
        .waitFor({ state: 'attached', timeout: 2200 }).catch(() => {});
    }

    const extractCardsFromCurrentPage = async () =>
      page.evaluate(() => {
        const links = Array.from(document.querySelectorAll('a.hfpxzc')) as HTMLAnchorElement[];
        const items: Array<{
          name: string;
          href: string;
          cardText: string;
          ratingAria: string;
          metaLines: string[];
          reviewSnippet: string;
        }> = [];

        for (const link of links) {
          const name = (link.getAttribute('aria-label') || '').trim();
          const href = link.href || '';
          const card = link.closest('div.Nv2PK') || link.parentElement;
          const cardText = (card?.textContent || '').replace(/\s+/g, ' ').trim();
          const ratingEl = card?.querySelector('span[role="img"][aria-label]');
          const ratingAria = ratingEl?.getAttribute('aria-label') || '';
          const metaNodes = Array.from(card?.querySelectorAll('.W4Efsd') || []);
          const metaLines = metaNodes
            .filter((el) => !el.querySelector('.W4Efsd'))
            .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          const snippetNode = card?.querySelector('.ah5Ghc');
          let reviewSnippet = (snippetNode?.textContent || '').replace(/\s+/g, ' ').trim();
          if (!reviewSnippet) {
            const quoteMatch = cardText.match(/["“]([^"”]{18,180})["”]/);
            if (quoteMatch) reviewSnippet = quoteMatch[1].trim();
          }
          // Reject bare rating strings like "4,6(1.714)" or non-prose fragments
          if (
            reviewSnippet &&
            (/^\d[.,]\d/.test(reviewSnippet) || reviewSnippet.split(/\s+/).length < 3)
          ) {
            reviewSnippet = '';
          }
          if (name && href) {
            items.push({ name, href, cardText, ratingAria, metaLines, reviewSnippet });
          }
        }
        return items;
      });

    // Extract structured listing data directly from Google Maps result cards (.Nv2PK + .W4Efsd lines)
    const extracted = await extractCardsFromCurrentPage();
    const queriesUsed = [opts.query];
    let blockedReason: string | undefined = extracted.length ? undefined : 'Daftar utama Google Maps tidak terbaca.';

    // Product-Similarity Query Expansion: automatically scan sibling Indonesian synonyms/brands
    // so similar products (e.g. Mixue/Es Krim/Es Teh, Ayam Penyet for Pecel Lele, Pangkas Rambut for Barbershop,
    // Minimarket for Sembako, Cuci Motor for Bengkel) are included instead of skipped!
    const isCustomQuery = opts.customQuery ??
      (opts.query.trim().toLowerCase() !== opts.category.primarySearchQuery.trim().toLowerCase());
    const expandedQueries = buildSimilaritySearchQueries(
      opts.category,
      isCustomQuery ? opts.query : undefined,
      'deep',
      opts.includeSimilarProducts !== false
    );
    const synonym = equivalentQuery(opts.query);
    const localTerms = opts.category.id === 'barbershop' && ['barber shop', 'barbershop', 'pangkas rambut'].includes(opts.query.trim().toLowerCase())
      ? ['barber shop', 'pangkas rambut'] : [];
    const extraQueries = [...new Set([...expandedQueries.slice(1), ...(synonym ? [synonym] : []), ...localTerms])]
      .filter(q => q.toLowerCase() !== opts.query.toLowerCase()).slice(0, 2);
    const sectors = planGrid(opts.lat, opts.lng, opts.radiusMeters, extracted.length,
      // A full first batch can be the only batch returned for dense barber searches.
      localTerms.length && opts.radiusMeters < 1200 ? 20 : targetFetchCount);
    const searches = [
      ...sectors.map(point => ({ ...point, query: opts.query, zoom: Math.min(18, zoom + 2), sector: true })),
      ...extraQueries.map(query => ({ query, lat: opts.lat, lng: opts.lng, zoom, sector: false })),
    ];
    const passes: ScanPass[] = [
      { query: opts.query, lat: opts.lat, lng: opts.lng, status: extracted.length ? 'ok' : 'failed', cards: extracted.length },
      ...searches.map(({ query, lat, lng }) => ({ query, lat, lng, status: 'skipped' as const, cards: 0 })),
    ];
    const deadline = Date.now() + 75000;
    for (const [index, search] of searches.entries()) {
      if (Date.now() > deadline) {
        blockedReason = 'Batas waktu pemindaian tambahan tercapai.';
        break;
      }
      const pass = passes[index + 1];
      pass.status = 'failed';
      const extraQ = search.query;
      opts.onProgress?.(
        search.sector ? 'Memindai bagian area ' + (index + 1) + '/' + sectors.length : 'Memindai variasi kata kunci',
        extraQ
      );
      const extraUrl = `https://www.google.com/maps/search/${encodeURIComponent(
        extraQ
      )}/@${search.lat},${search.lng},${search.zoom}z?hl=id&gl=id`;
      const loaded = await page.goto(extraUrl, { waitUntil: 'domcontentloaded', timeout: 10000 }).catch(() => null);
      if (page.url().includes('/sorry/') || loaded?.status() === 429) {
        blockedReason = 'Google Maps membatasi pemindaian tambahan. Hasil hanya mencakup bagian yang berhasil dibaca.';
        break;
      }
      if (!loaded?.ok()) {
        blockedReason = 'Sebagian pencarian tambahan tidak dapat dimuat.';
        continue;
      }
      if (!queriesUsed.includes(extraQ)) queriesUsed.push(extraQ);

      const hasExtraFeed = await page
        .waitForSelector('a.hfpxzc', { timeout: 5000 })
        .then(() => true)
        .catch(() => false);
      if (!hasExtraFeed) {
        if (emptyResults.test(await page.locator('body').innerText().catch(() => ''))) pass.status = 'ok';
        else blockedReason = 'Sebagian daftar Google Maps tidak dapat dibaca.';
        continue;
      }

      // A fixed delay can repeatedly collect just the first batch on slower networks.
      const links = page.locator('a.hfpxzc');
      let stalled = 0;
      const deepAlias = !search.sector && localTerms.length > 0;
      for (let round = 0; round < (deepAlias ? 14 : 6) && stalled < (deepAlias ? 3 : 2) && Date.now() < deadline; round++) {
        const count = await links.count();
        if (count >= (deepAlias ? 100 : 40)) break;
        const more = await page.evaluate(() => {
          const feed = document.querySelector('div[role="feed"]');
          if (!feed || /akhir daftar|end of the list/i.test(feed.textContent ?? '')) return false;
          feed.scrollTop = feed.scrollHeight;
          return true;
        }).catch(() => false);
        if (!more) break;
        const grew = await links.nth(count).waitFor({ state: 'attached', timeout: 1500 })
          .then(() => true).catch(() => false);
        stalled = grew ? 0 : stalled + 1;
      }
      const extraCards = await extractCardsFromCurrentPage();
      pass.cards = extraCards.length;
      if (pass.cards) pass.status = 'ok';
      else blockedReason = 'Sebagian kartu Google Maps tidak terbaca.';
      extracted.push(...extraCards);
    }

    const cleanText = (s: string) =>
      s
        .replace(/[\uE000-\uF8FF]/g, '')
        .replace(/\b(Pesan online|Makan di tempat|Bawa pulang|Pesan antar|Situs web|Rute|Telepon|Order online|Dine-in|Takeout|Delivery)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    const competitors: RawCompetitor[] = [];
    let missingCoordinates = 0;

    for (let i = 0; i < extracted.length; i++) {
      const item = extracted[i];

      // Capture permanently closed listings transparently (anti-survivorship bias) instead of discarding them!
      const isPermanentlyClosed = /tutup permanen|permanently closed/i.test(item.cardText);

      // Extract exact coordinates embedded in Google Maps place URL (!3dLAT!4dLNG)
      const coordMatch = item.href.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
      if (!coordMatch) { missingCoordinates++; continue; }
      const pLat = parseFloat(coordMatch[1]);
      const pLng = parseFloat(coordMatch[2]);

      // Parse rating & review count from aria-label (e.g. "4,7 bintang 1.245 Ulasan" or "4.7 stars 1,245 Reviews")
      let rating: number | null = null;
      let reviewCount = 0;

      const ariaRatingMatch = item.ratingAria.match(/(\d[.,]\d)/);
      if (ariaRatingMatch) {
        rating = parseFloat(ariaRatingMatch[1].replace(',', '.'));
      }
      const ariaReviewMatch = item.ratingAria.match(
        /(\d+(?:[.,]\d+)?(?:\s*(?:rb|ribu|k))?)\s*(?:ulasan|review)/i
      );
      if (ariaReviewMatch) {
        reviewCount = parseIndonesianNumber(ariaReviewMatch[1]);
      }

      // Secondary parse from card text if aria didn't include reviews (e.g. "4,6(823)")
      if (rating === null || reviewCount === 0) {
        const inlineMatch = item.cardText.match(/(\d[.,]\d)\s*\(([\d.,\srbk]+)\)/i);
        if (inlineMatch) {
          if (rating === null) rating = parseFloat(inlineMatch[1].replace(',', '.'));
          if (reviewCount === 0) reviewCount = parseIndonesianNumber(inlineMatch[2]);
        }
      }

      // Parse category, address, and opening hours from clean .W4Efsd segments
      const rawSegments = (item.metaLines.length > 0 ? item.metaLines : [item.cardText.replace(item.name, '')])
        .flatMap((line) => line.split('·'))
        .map((s) => cleanText(s))
        .filter((s) => s.length >= 2);

      let categoryText = 'Kategori tidak tersedia';
      let addressText = 'Tercatat di Google Maps';
      let openingHoursText: string | null = null;

      for (const seg of rawSegments) {
        if (seg === item.name) continue;
        if (/^\d[.,]\d|^Rp\s|^\$|^\(\d|Tidak ada ulasan|ulasan$/i.test(seg)) continue;
        if (/^\d{1,2}[.:]\d{2}$/.test(seg)) continue; // Ignore bare timestamps like "00.00"
        if (/^(buka|tutup|open|closed|24 jam)/i.test(seg) || /tutup pukul|buka pukul|buka 24 jam|closes|opens/i.test(seg)) {
          openingHoursText = openingHoursText ? `${openingHoursText} · ${seg}` : seg;
          continue;
        }
        if (/^(Jl\.|Jalan|Gg\.|Gang|No\.|Blok|Ruko|Komp|Kec\.|Kel\.|RT|RW|Plaza|Mall|Apartemen|Gd\.|Gedung|Lt\.|Lantai)/i.test(seg) || /\bJl\.|\bJalan\b|\bNo\.\s*\d|\bRT\.?\d/i.test(seg)) {
          addressText = seg;
          continue;
        }
        if (categoryText === 'Kategori tidak tersedia' && seg.length >= 3 && seg.length <= 42 && !/\d{2,}/.test(seg)) {
          categoryText = seg;
        } else if (addressText === 'Tercatat di Google Maps' && seg.length >= 6 && seg.length <= 90 && !/^(buka|tutup)/i.test(seg)) {
          addressText = seg;
        }
      }

      const priceLevel = parsePriceLevel(item.cardText);
      const hoursInfo = detectHoursInfo(openingHoursText || item.cardText);

      // Extract place ID if available in URL
      const placeId = placeKey(item.name, pLat, pLng, item.href);
      const cardPhone = extractPhoneFromText(item.cardText);

      competitors.push({
        id: placeId,
        name: item.name,
        category: categoryText,
        address: addressText,
        lat: pLat,
        lng: pLng,
        rating,
        reviewCount,
        reviewSnippet: item.reviewSnippet ? cleanText(item.reviewSnippet).replace(/^["“]|["”]$/g, '') : null,
        priceLevel,
        isOpenNow: isPermanentlyClosed ? false : hoursInfo.isOpenNow,
        isPermanentlyClosed,
        openingHoursText: isPermanentlyClosed ? 'Tutup permanen' : openingHoursText,
        closesLate: hoursInfo.closesLate,
        is24Hours: hoursInfo.is24Hours,
        phone: cardPhone.phone,
        whatsappUrl: cardPhone.whatsappUrl,
        email: null,
        website: null,
        instagramUrl: null,
        googleMapsUrl: item.href,
        source: 'google_maps_scrape',
      });
    }

    if (!extracted.length) blockedReason = 'Daftar tempat Google Maps tidak terbaca.';
    if (!competitors.length && extracted.length) blockedReason = 'Koordinat tempat di Google Maps tidak terbaca.';
    const unique = distinctPlaces(competitors);
    return { competitors: unique, queriesUsed, blockedReason,
      report: { passes, missingCoordinates, duplicates: competitors.length - unique.length } };
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * 4. OpenStreetMap Overpass Fallback (100% Free Live Geospatial Data, Zero API Key)
 */
async function collectFromOsmOverpass(opts: CollectOptions): Promise<RawCompetitor[]> {
  opts.onProgress?.(
    'Mengambil data kompetitor dari OpenStreetMap Overpass API...',
    `Radius ${opts.radiusMeters}m`
  );

  const radius = Math.min(Math.max(opts.radiusMeters, 500), 10000);
  const filterClauses = opts.category.osmFilters
    .map((f) =>
      f.value === '*'
        ? `nwr["${f.key}"]["name"](around:${radius},${opts.lat},${opts.lng});`
        : `nwr["${f.key}"="${f.value}"](around:${radius},${opts.lat},${opts.lng});`
    )
    .join('\n  ');

  const query = `
[out:json][timeout:12];
(
  ${filterClauses}
);
out center 120;
`;

  const elements = await fetchOverpassJson(query, 12000);
  const seen = new Set<string>();
  const competitors: RawCompetitor[] = [];

  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;
    const name = tags.name || tags.brand;
    if (!name) continue;

    // For custom category with wildcard shop, filter loosely by query tokens
    if (opts.category.id === 'custom') {
      const tokens = opts.query
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 3);
      const haystack = `${name} ${tags.shop || ''} ${tags.amenity || ''} ${tags.cuisine || ''}`.toLowerCase();
      if (tokens.length > 0 && !tokens.some((t) => haystack.includes(t))) {
        continue;
      }
    }

    const pLat = el.lat ?? el.center?.lat;
    const pLng = el.lon ?? el.center?.lon;
    if (typeof pLat !== 'number' || typeof pLng !== 'number') continue;

    const key = `${name.toLowerCase()}|${pLat.toFixed(4)}|${pLng.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const addrParts = [tags['addr:street'], tags['addr:housenumber'], tags['addr:suburb'], tags['addr:city']].filter(
      Boolean
    );
    const hours = tags.opening_hours || null;
    const hoursInfo = detectHoursInfo(hours || '');
    const osmPhone = formatIndonesianPhone(tags.phone || tags['contact:phone']);
    const osmEmail = tags.email || tags['contact:email'] || null;
    const osmWebsite = tags.website || tags['contact:website'] || null;

    competitors.push({
      id: `osm-${el.type}-${el.id}`,
      name,
      category: [tags.cuisine, tags.shop, tags.amenity, tags.leisure].filter(Boolean).join(' ').replaceAll('_', ' ') || 'Kategori tidak tersedia',
      address: addrParts.join(', ') || 'Tercatat di OpenStreetMap',
      lat: pLat,
      lng: pLng,
      rating: null,
      reviewCount: 0,
      priceLevel: null,
      isOpenNow: hoursInfo.isOpenNow,
      openingHoursText: hours,
      closesLate: hoursInfo.closesLate,
      is24Hours: hoursInfo.is24Hours,
      phone: osmPhone.phone,
      whatsappUrl: osmPhone.whatsappUrl,
      email: osmEmail,
      website: osmWebsite,
      instagramUrl: tags['contact:instagram'] || (osmWebsite?.includes('instagram.com') ? osmWebsite : null),
      googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${name} ${pLat},${pLng}`
      )}`,
      source: 'osm_overpass',
    });
  }

  return competitors;
}

export async function collectCompetitors(opts: CollectOptions): Promise<ScrapeResult> {
  const result = await collectFromProvider(opts);
  const unique = distinctPlaces(result.competitors);
  const missing = result.competitors.filter(c => !Number.isFinite(c.lat) || !Number.isFinite(c.lng)).length;
  result.competitors = unique.filter(c => Number.isFinite(c.lat) && Number.isFinite(c.lng));
  result.report ??= {
    passes: [{ query: opts.query, lat: opts.lat, lng: opts.lng,
      status: result.scanStatus === 'failed' ? 'failed' : 'ok', cards: result.totalRawFound }],
    missingCoordinates: missing, duplicates: result.totalRawFound - unique.length,
  };
  result.totalRawFound = result.competitors.length;
  return result;
}

async function collectFromProvider(opts: CollectOptions): Promise<ScrapeResult> {
  const notes: string[] = [];
  const effectiveGoogleKey = opts.googlePlacesApiKey?.trim() || '';
  const effectiveSerpKey = opts.serpApiKey?.trim() || '';



  // Explicit Google Places API mode OR auto mode when API key is configured
  if (opts.mode === 'google_places_api' || (opts.mode === 'auto' && effectiveGoogleKey)) {
    if (!effectiveGoogleKey) {
      notes.push('Google Places API Key belum diisi, beralih ke Google Maps Live Scraper.');
    } else {
      try {
        const raw = await collectFromGooglePlacesApi(opts, effectiveGoogleKey);
        return {
          scanStatus: 'success',
          competitors: raw,
          primarySource: 'google_places_api',
          primarySourceLabel: 'Google Places API (New — Resmi)',
          totalRawFound: raw.length,
          notes,
          usedFallback: false,
        };
      } catch (err) {
        notes.push(
          `Google Places API gagal (${err instanceof Error ? err.message : 'kesalahan jaringan'}), beralih ke metode berikutnya.`
        );
      }
    }
  }

  // Explicit SerpApi mode OR auto mode when SerpApi key is configured
  if (opts.mode === 'serpapi' || (opts.mode === 'auto' && effectiveSerpKey)) {
    if (!effectiveSerpKey) {
      notes.push('SerpApi Key belum diisi, beralih ke Google Maps Live Scraper.');
    } else {
      try {
        const raw = await collectFromSerpApi(opts, effectiveSerpKey);
        return {
          scanStatus: 'success',
          competitors: raw,
          primarySource: 'serpapi',
          primarySourceLabel: 'SerpApi Google Maps Engine',
          totalRawFound: raw.length,
          notes,
          usedFallback: false,
        };
      } catch (err) {
        notes.push(
          `SerpApi gagal (${err instanceof Error ? err.message : 'kesalahan jaringan'}), beralih ke metode berikutnya.`
        );
      }
    }
  }

  // Google Maps Live Scraper (Default when mode is 'auto' or 'google_maps_scrape')
  if (opts.mode !== 'osm_overpass') {
    const fallback = notes.length > 0;
    try {
      const scraped = await scrapeGoogleMapsLive(opts);
      if (scraped.blockedReason) {
        notes.push(scraped.blockedReason);
      }
      if (scraped.competitors.length > 0 || !scraped.blockedReason) {
        return {
          scanStatus: scraped.blockedReason ? 'partial' : 'success',
          competitors: scraped.competitors,
          primarySource: 'google_maps_scrape',
          primarySourceLabel: 'Google Maps Live (Cloudflare Chromium)',
          queriesUsed: scraped.queriesUsed,
          report: scraped.report,
          totalRawFound: scraped.competitors.length,
          notes,
          usedFallback: fallback,
        };
      }
    } catch (err) {
      notes.push(
        `Google Maps Live Scraper mengalami kendala (${'browser tidak tersedia atau waktu habis'}), beralih otomatis ke OpenStreetMap Overpass.`
      );
    }
  }

  // Fallback / Explicit OSM Overpass API
  let osmRaw: RawCompetitor[];
  try {
    osmRaw = await collectFromOsmOverpass(opts);
  } catch {
    return {
      scanStatus: 'failed', competitors: [], primarySource: 'osm_overpass',
      primarySourceLabel: 'OpenStreetMap tidak tersedia', totalRawFound: 0,
      notes: [...notes, 'Overpass gagal merespons. Jumlah pesaing belum diketahui.'],
      usedFallback: opts.mode !== 'osm_overpass',
    };
  }

  const usedFallback = opts.mode !== 'osm_overpass';
  if (usedFallback) {
    notes.push(
      'Data kompetitor diambil dari OpenStreetMap Overpass (catatan: OSM tidak menyimpan rating & jumlah ulasan Google Maps; masukkan Google Places API Key atau gunakan mode Live Scraper untuk akurasi rating penuh).'
    );
  }
  return {
    scanStatus: usedFallback || opts.radiusMeters > 10000 ? 'partial' : 'success',
    competitors: osmRaw,
    primarySource: 'osm_overpass',
    primarySourceLabel: 'OpenStreetMap Overpass API (Gratis / Live)',
    totalRawFound: osmRaw.length,
    notes,
    usedFallback,
  };
}

export interface MultiSectorScanOutcome {
  sectorStatus: Record<string, ScanStatus>;
  primarySource: Exclude<DataSourceMode, 'auto'>;
  byCategoryId: Record<string, RawCompetitor[]>;
  primarySourceLabel: string;
  totalRawFound: number;
  notes: string[];
}

/**
 * Fast Multi-Sector Census: scans all 12 preset Indonesian UMKM categories around (lat, lng)
 * reusing ONE Chromium browser with 4 concurrent contexts (or Google Places API / OSM fallback).
 */
export async function scanMultiSectorCompetitors(opts: {
  binding: BrowserRun;
  categories: BusinessCategoryConfig[];
  lat: number;
  lng: number;
  radiusMeters: number;
  mode: DataSourceMode;
  googlePlacesApiKey?: string;
  serpApiKey?: string;
  onProgress?: (completed: number, total: number, categoryLabel: string) => void;
}): Promise<MultiSectorScanOutcome> {
  const notes: string[] = [];
  const byCategoryId: Record<string, RawCompetitor[]> = {};
  const sectorStatus: Record<string, ScanStatus> = {};
  for (const cat of opts.categories) sectorStatus[cat.id] = 'failed';
  const effectiveGoogleKey =
    opts.googlePlacesApiKey?.trim() || '';
  const effectiveSerpKey =
    opts.serpApiKey?.trim() || '';

  // Isolate provider failures per sector. Never let late responses overwrite a fallback.
  for (const provider of ['google_places_api', 'serpapi'] as const) {
    const google = provider === 'google_places_api';
    const key = google ? effectiveGoogleKey : effectiveSerpKey;
    if (!key || (opts.mode !== 'auto' && opts.mode !== provider)) continue;
    const collect = google ? collectFromGooglePlacesApi : collectFromSerpApi;
    const label = google ? 'Google Places API' : 'SerpApi';
    let done = 0;
    await Promise.all(opts.categories.map(async cat => {
      try {
        byCategoryId[cat.id] = await collect({
          query: cat.primarySearchQuery, lat: opts.lat, lng: opts.lng,
          radiusMeters: opts.radiusMeters, category: cat, mode: provider, maxResults: 20,
        }, key);
        sectorStatus[cat.id] = 'success';
      } catch {
        byCategoryId[cat.id] = [];
        sectorStatus[cat.id] = 'failed';
      }
      opts.onProgress?.(++done, opts.categories.length, cat.shortLabel);
    }));
    if (Object.values(sectorStatus).includes('success')) {
      return {
        byCategoryId, sectorStatus, primarySource: provider, primarySourceLabel: label,
        totalRawFound: Object.values(byCategoryId).reduce((sum, items) => sum + items.length, 0), notes,
      };
    }
    notes.push(label + ' tidak tersedia untuk semua sektor. Mencoba sumber berikutnya.');
  }

  // 3. Google Maps Live Multi-Sector Census via ONE shared headless Chromium (4 concurrent workers)
  if (opts.mode !== 'osm_overpass') {
    const zoom = radiusToGoogleMapsZoom(opts.radiusMeters);
    const browser = await launch(opts.binding).catch(() => null);
    if (!browser) {
      notes.push('Browser Cloudflare tidak tersedia. Sensus menggunakan OpenStreetMap.');
    } else {
      let blockedDetected = false;

      try {
        let cursor = 0;
        let completed = 0;
        const concurrency = 2;

        const scanOneSector = async (cat: BusinessCategoryConfig): Promise<RawCompetitor[]> => {
          if (blockedDetected) return [];
          const context = await browser.newContext({
            locale: 'id-ID',
            timezoneId: 'Asia/Jakarta',
            viewport: { width: 1280, height: 860 },
            geolocation: { latitude: opts.lat, longitude: opts.lng },
            permissions: ['geolocation'],
          });

          try {
            const page = await context.newPage();


            const queriesToRun = buildSimilaritySearchQueries(cat, undefined, 'census');

            const extracted: Array<{ name: string; category: string; href: string; cardText: string; ratingAria: string }> = [];

            let incomplete = false;
            for (const qText of queriesToRun) {
              if (blockedDetected) break;
              const targetUrl = `https://www.google.com/maps/search/${encodeURIComponent(
                qText
              )}/@${opts.lat},${opts.lng},${zoom}z?hl=id&gl=id`;

              const response = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => null);
              if (response?.status() === 429 || page.url().includes('/sorry/')) {
                blockedDetected = true;
                return [];
              }

              if (!response?.ok()) { incomplete = true; continue; }
              const hasFeed = await page
                .waitForSelector('div[role="feed"], a.hfpxzc', { timeout: 9000 })
                .then(() => true)
                .catch(() => false);
              if (!hasFeed) {
                const visibleText = await page.locator('body').innerText().catch(() => '');
                if (!emptyResults.test(visibleText)) incomplete = true;
                continue;
              }

              // Keep 12-sector scan fast while thoroughly scanning sub-queries
              const scrollRounds = queriesToRun.length > 1 ? 2 : 4;
              let prev = 0;
              for (let round = 0; round < scrollRounds; round++) {
                const count = await page.locator('a.hfpxzc').count();
                if (count >= 26 || (round >= 2 && count === prev)) break;
                prev = count;
                await page
                  .evaluate(() => {
                    const feed = document.querySelector('div[role="feed"]');
                    if (feed) feed.scrollTop = feed.scrollHeight;
                  })
                  .catch(() => {});
                await page.waitForTimeout(700);
              }

              const batchExtracted = await page.evaluate(() => {
                const links = Array.from(document.querySelectorAll('a.hfpxzc')) as HTMLAnchorElement[];
                return links.map((link) => {
                  const name = (link.getAttribute('aria-label') || '').trim();
                  const href = link.href || '';
                  const card = link.closest('div.Nv2PK') || link.parentElement;
                  const cardText = (card?.textContent || '').replace(/\s+/g, ' ').trim();
                  const ratingAria =
                    card?.querySelector('span[role="img"][aria-label]')?.getAttribute('aria-label') || '';
                  const category = Array.from(card?.querySelectorAll('.W4Efsd') ?? [])
                    .filter(el => !el.querySelector('.W4Efsd'))
                    .map(el => (el.textContent || '').split('·')[0].replace(/[\uE000-\uF8FF]/g, '').trim())
                    .find(text => text.length > 2 && text.length < 60 && !/^(?:\d|Rp|Buka|Tutup|Open|Closed|Jl\.|Jalan|Tidak ada ulasan)/i.test(text))
                    || 'Kategori tidak tersedia';
                  return { name, category, href, cardText, ratingAria };
                });
              });
              if (!batchExtracted.length) incomplete = true;
              extracted.push(...batchExtracted);
            }

            const list: RawCompetitor[] = [];
            const seen = new Set<string>();

            for (let i = 0; i < extracted.length; i++) {
              const item = extracted[i];
              if (!item.name || !item.href) continue;
              // Keep permanently closed shops tagged for anti-survivorship bias transparency
              const isPermanentlyClosed = /tutup permanen|permanently closed/i.test(item.cardText);
              const coordMatch = item.href.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
              if (!coordMatch) continue;
              const pLat = parseFloat(coordMatch[1]);
              const pLng = parseFloat(coordMatch[2]);
              const key = placeKey(item.name, pLat, pLng, item.href);
              if (seen.has(key)) continue;
              seen.add(key);

              let rating: number | null = null;
              let reviewCount = 0;
              const rMatch = item.ratingAria.match(/(\d[.,]\d)/);
              if (rMatch) rating = parseFloat(rMatch[1].replace(',', '.'));
              const revMatch = item.ratingAria.match(
                /(\d+(?:[.,]\d+)?(?:\s*(?:rb|ribu|k))?)\s*(?:ulasan|review)/i
              );
              if (revMatch) reviewCount = parseIndonesianNumber(revMatch[1]);
              if (rating === null || reviewCount === 0) {
                const inline = item.cardText.match(/(\d[.,]\d)\s*\(([\d.,\srbk]+)\)/i);
                if (inline) {
                  if (rating === null) rating = parseFloat(inline[1].replace(',', '.'));
                  if (reviewCount === 0) reviewCount = parseIndonesianNumber(inline[2]);
                }
              }

              list.push({
                id: key,
                name: item.name,
                category: item.category,
                address: 'Tercatat di Google Maps',
                lat: pLat,
                lng: pLng,
                rating,
                reviewCount,
                priceLevel: parsePriceLevel(item.cardText),
                isOpenNow: isPermanentlyClosed ? false : null,
                isPermanentlyClosed,
                openingHoursText: isPermanentlyClosed ? 'Tutup permanen' : null,
                googleMapsUrl: item.href,
                source: 'google_maps_scrape',
              });
            }

            sectorStatus[cat.id] = !list.length && (incomplete || extracted.length > 0)
              ? 'failed' : incomplete ? 'partial' : 'success';
            return list;
          } finally {
            await context.close().catch(() => {});
          }
        };

        const worker = async () => {
          while (cursor < opts.categories.length) {
            const cat = opts.categories[cursor++];
            try {
              byCategoryId[cat.id] = await scanOneSector(cat);
            } catch {
              byCategoryId[cat.id] = [];
            }
            completed++;
            opts.onProgress?.(completed, opts.categories.length, cat.shortLabel);
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(concurrency, opts.categories.length) }, () => worker())
        );

        const totalRawFound = Object.values(byCategoryId).reduce((s, arr) => s + arr.length, 0);
        if (!blockedDetected && (totalRawFound > 0 || Object.values(sectorStatus).includes('success'))) {
          return {
            byCategoryId, sectorStatus, primarySource: 'google_maps_scrape',
            primarySourceLabel: 'Google Maps Live Census (12 Sektor UMKM)',
            totalRawFound,
            notes,
          };
        }
        if (blockedDetected) {
          notes.push(
            'Google Maps membatasi pemindaian paralel sementara; beralih ke sensus OpenStreetMap Overpass.'
          );
        }
      } finally {
        await browser.close().catch(() => {});
      }
    }

  }
  // 4. OpenStreetMap Overpass Multi-Sector Fallback
  let done = 0;
  for (const cat of opts.categories) {
    try {
      byCategoryId[cat.id] = await collectFromOsmOverpass({
        query: cat.primarySearchQuery,
        lat: opts.lat,
        lng: opts.lng,
        radiusMeters: opts.radiusMeters,
        category: cat,
        mode: 'osm_overpass',
      });
      sectorStatus[cat.id] = opts.radiusMeters > 10000 || opts.mode !== 'osm_overpass' ? 'partial' : 'success';
    } catch {
      sectorStatus[cat.id] = 'failed';
      byCategoryId[cat.id] = [];
    }
    done++;
    opts.onProgress?.(done, opts.categories.length, cat.shortLabel);
  }

  const totalRawFound = Object.values(byCategoryId).reduce((s, arr) => s + arr.length, 0);
  notes.push('Sensus multi-sektor menggunakan data geospasial terbuka OpenStreetMap Overpass.');
  return {
    byCategoryId, sectorStatus, primarySource: 'osm_overpass',
    primarySourceLabel: 'OpenStreetMap Overpass (Sensus 12 Sektor)',
    totalRawFound,
    notes,
  };
}

// ============================================================================
