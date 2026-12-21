import { assessEvidence, ringLimits } from '../shared/assessment.ts';

import type {
  AnalyzedCompetitor,
  AnchorPOI,
  AssessmentResult,
  BusinessCategoryConfig,
  ClosedCompetitor,
  DataProvenance,
  MarketChurnReport,
  ParameterBreakdown,
  PriceTier,
  RawCompetitor,
  RingSummary,
  RingZone,
  StrategicPlaybook,
  SweetSpotCandidate,
  ThreatLevel,
} from '../shared/types.ts';
import { bearingDegrees, bearingToCompassId, destinationPoint, haversineMeters } from './geo.ts';
import { classifyProductSimilarity } from '../shared/productSimilarity.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function scoreToStatus(score: number): 'unggul' | 'baik' | 'waspada' | 'kritis' {
  if (score >= 76) return 'unggul';
  if (score >= 58) return 'baik';
  if (score >= 40) return 'waspada';
  return 'kritis';
}

function detectChain(name: string, chains: string[]): string | undefined {
  const lower = name.toLowerCase();
  return chains.find((c) => lower.includes(c.toLowerCase()));
}

function getRingZone(
  distanceMeters: number,
  radiusMeters: number
): { zone: RingZone; weight: number } {
  const { r1, r2 } = ringLimits(radiusMeters);
  if (distanceMeters <= r1) return { zone: 'inti', weight: 3.0 };
  if (distanceMeters <= r2) return { zone: 'primer', weight: 1.8 };
  return { zone: 'sekunder', weight: 1.0 };
}

function computeAttractiveness(
  rating: number | null,
  reviewCount: number,
  isChain: boolean,
  hasRatingData: boolean
): number {
  const effectiveRating = rating ?? (hasRatingData ? 4.1 : 4.2);
  const reviewSignal = hasRatingData ? Math.log(1 + Math.max(reviewCount, 3)) : 2.6;
  const ratingFactor = Math.pow(Math.max(effectiveRating, 2.5) / 4.2, 1.5);
  const chainBoost = isChain ? 1.45 : 1.0;
  return Number((ratingFactor * (1 + reviewSignal) * chainBoost).toFixed(2));
}

function fmtDist(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  const km = meters / 1000;
  return `${Number.isInteger(km) ? km : km.toFixed(2).replace('.', ',')} km`;
}

/**
 * Calibrates effective saturation area for wide regional catchments (> 3 km up to 25 km)
 * so Google Maps' per-query listing cap (~45-60 results) does not artificially understate saturation.
 */
function effectiveSaturationCapacity(areaKm2: number, thresholdPerKm2: number): number {
  const effectiveAreaKm2 =
    areaKm2 <= 28.3 ? areaKm2 : 28.3 + Math.sqrt(areaKm2 - 28.3) * 1.15;
  return Math.max(3.5, Math.min(72, effectiveAreaKm2 * thresholdPerKm2));
}

function effectiveHuffDistanceKm(competitorDistMeters: number, radiusMeters: number): number {
  const avgCatchmentKm = Math.max(0.18, (Math.min(radiusMeters, 5000) * 0.42) / 1000);
  const compKm = (competitorDistMeters * 0.65) / 1000;
  return Math.sqrt(avgCatchmentKm * avgCatchmentKm + compKm * compKm);
}

function computeCannibalizationForPoint(
  lat: number,
  lng: number,
  radiusMeters: number,
  competitors: RawCompetitor[],
  category: BusinessCategoryConfig,
  hasRatingData: boolean,
  customKeyword?: string,
  includeSimilarProducts = true
): { mci: number; ring1Count: number } {
  const areaKm2 = Math.PI * Math.pow(radiusMeters / 1000, 2);
  const avgCatchmentKm = Math.max(0.18, (Math.min(radiusMeters, 5000) * 0.42) / 1000);
  let weightedEffective = 0;
  let ring1Count = 0;
  let minDist = Infinity;
  let totalGravity = 0;

  // Micro-Catchment Core Calibration: when scanning wide radii (e.g. 5-25 km) for impulse/micro businesses,
  // ALSO measure saturation strictly inside the category's real micro-catchment (e.g. <= 1.5 km)
  // so a wide 78 km² radius NEVER dilutes local crowding!
  const isWideForCategory = radiusMeters > category.microCatchmentRadiusMeters;
  let microWeightedEffective = 0;
  let microCount = 0;

  for (const c of competitors) {
    const dist = haversineMeters(lat, lng, c.lat, c.lng);
    if (dist > radiusMeters) continue;
    const sim = c.similarityHint
      ? {
          similarityType: c.similarityHint.similarityType,
          similarityWeight: c.similarityHint.similarityWeight,
          isNonRetailSupplier: false,
          isIrrelevant: false,
        }
      : classifyProductSimilarity(c, category, customKeyword);
    if (sim.isNonRetailSupplier || sim.isIrrelevant || sim.similarityWeight <= 0) continue;
    if (!includeSimilarProducts && sim.similarityType === 'serupa') continue;

    if (dist < minDist) minDist = dist;
    const { zone, weight } = getRingZone(dist, radiusMeters);
    if (zone === 'inti') ring1Count++;
    const isChain = Boolean(detectChain(c.name, category.nationalChains));
    const weightedUnit = weight * sim.similarityWeight * (isChain ? 1.25 : 1.0);
    weightedEffective += weightedUnit;

    if (isWideForCategory && dist <= category.microCatchmentRadiusMeters) {
      microCount++;
      const microZone = getRingZone(dist, category.microCatchmentRadiusMeters);
      microWeightedEffective += microZone.weight * sim.similarityWeight * (isChain ? 1.25 : 1.0);
    }

    const attr = computeAttractiveness(c.rating, c.reviewCount, isChain, hasRatingData) * sim.similarityWeight;
    const effKm = effectiveHuffDistanceKm(dist, radiusMeters);
    totalGravity += attr / Math.pow(effKm, category.huffDistanceDecay);
  }

  const expectedCapacity = effectiveSaturationCapacity(areaKm2, category.saturationThresholdPerKm2);
  let satRatio = weightedEffective / expectedCapacity;

  if (isWideForCategory && microCount > 0) {
    const microAreaKm2 = Math.PI * Math.pow(category.microCatchmentRadiusMeters / 1000, 2);
    const microCapacity = effectiveSaturationCapacity(microAreaKm2, category.saturationThresholdPerKm2);
    const microSatRatio = microWeightedEffective / microCapacity;
    satRatio = Math.max(satRatio, microSatRatio);
  }

  const densityRisk = clamp((1 - Math.exp(-satRatio * 0.78)) * 100, 0, 100);
  const proximityRisk =
    minDist === Infinity
      ? 0
      : minDist < category.minSafeDistanceMeters
        ? clamp(((category.minSafeDistanceMeters - minDist) / category.minSafeDistanceMeters) * 100, 18, 100)
        : clamp((category.minSafeDistanceMeters / minDist) * 32, 0, 32);

  const newEntrantGravity =
    computeAttractiveness(4.3, 18, false, hasRatingData) /
    Math.pow(avgCatchmentKm, category.huffDistanceDecay);
  const incumbentCapturePct =
    totalGravity > 0 ? (totalGravity / (totalGravity + newEntrantGravity)) * 100 : 0;

  const mci = clamp(
    Math.round(densityRisk * 0.46 + incumbentCapturePct * 0.36 + proximityRisk * 0.18),
    2,
    98
  );
  return { mci, ring1Count };
}

export interface ScoringInput {
  businessCategory: BusinessCategoryConfig;
  customKeyword?: string;
  includeSimilarProducts?: boolean;
  locationQuery: string;
  locationDisplayName: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  targetPriceTier: PriceTier;
  monthlyRentBudgetIdr?: number;
  rawCompetitors: RawCompetitor[];
  anchors: AnchorPOI[];
  anchorFetchUnavailable?: boolean;
  provenance: Omit<DataProvenance, 'totalWithinRadius'>;
}

export function runLocationAssessment(input: ScoringInput): AssessmentResult {
  const {
    businessCategory: cat,
    lat,
    lng,
    radiusMeters,
    targetPriceTier,
    monthlyRentBudgetIdr,
    rawCompetitors,
    anchors,
  } = input;

  const { r1: r1Limit, r2: r2Limit } = ringLimits(radiusMeters);
  const areaKm2 = Number((Math.PI * Math.pow(radiusMeters / 1000, 2)).toFixed(2));

  const includeSimilar = input.includeSimilarProducts !== false;

  // Split active vs permanently closed listings strictly within radiusMeters (Anti-Survivorship Bias)
  // Classify product similarity, exclude non-retail B2B wholesalers & unrelated cross-category noise,
  // and optionally exclude similar/substitute products when strict mode (includeSimilarProducts=false) is selected.
  const relevantCompetitors = rawCompetitors.filter((c) => {
    if (c.similarityHint) {
      if (!includeSimilar && c.similarityHint.similarityType === 'serupa') return false;
      return c.similarityHint.similarityWeight > 0;
    }
    const sim = classifyProductSimilarity(c, cat, input.customKeyword);
    if (sim.isNonRetailSupplier || sim.isIrrelevant || sim.similarityWeight <= 0) return false;
    if (!includeSimilar && sim.similarityType === 'serupa') return false;
    return true;
  });
  const activeRawCompetitors = relevantCompetitors.filter(c => !c.isPermanentlyClosed);
  const withinRaw = activeRawCompetitors
    .map((c) => ({ raw: c, dist: haversineMeters(lat, lng, c.lat, c.lng) }))
    .filter((item) => item.dist <= radiusMeters)
    .sort((a, b) => a.dist - b.dist);

  const closedCompetitors: ClosedCompetitor[] = relevantCompetitors
    .filter((c) => Boolean(c.isPermanentlyClosed))
    .map((c) => ({ raw: c, dist: haversineMeters(lat, lng, c.lat, c.lng) }))
    .filter((item) => item.dist <= radiusMeters)
    .sort((a, b) => a.dist - b.dist)
    .map(({ raw, dist }) => {
      const bearing = bearingDegrees(lat, lng, raw.lat, raw.lng);
      const compassDirection = bearingToCompassId(bearing);
      const { zone } = getRingZone(dist, radiusMeters);
      const matchedChain = detectChain(raw.name, cat.nationalChains);
      return {
        id: raw.id,
        name: raw.name,
        category: raw.category,
        address: raw.address,
        lat: raw.lat,
        lng: raw.lng,
        distanceMeters: dist,
        compassDirection,
        ringZone: zone,
        rating: raw.rating,
        reviewCount: raw.reviewCount,
        isChainBrand: Boolean(matchedChain),
        matchedChain,
        googleMapsUrl: raw.googleMapsUrl,
      };
    });

  const hasRatingData = withinRaw.some((w) => w.raw.rating !== null || w.raw.reviewCount > 0);

  // Huff Gravity calculation (Trade-Area Overlap Distance)
  const avgCatchmentKm = Math.max(0.18, (Math.min(radiusMeters, 5000) * 0.42) / 1000);
  const newEntrantBaseAttr = computeAttractiveness(4.3, 18, false, hasRatingData);
  const newEntrantGravity = newEntrantBaseAttr / Math.pow(avgCatchmentKm, cat.huffDistanceDecay);

  const intermediate = withinRaw.map(({ raw, dist }) => {
    const bearing = bearingDegrees(lat, lng, raw.lat, raw.lng);
    const compassDirection = bearingToCompassId(bearing);
    const { zone, weight } = getRingZone(dist, radiusMeters);
    const matchedChain = detectChain(raw.name, cat.nationalChains);
    const isChainBrand = Boolean(matchedChain);
    const similarity = raw.similarityHint
      ? {
          similarityType: raw.similarityHint.similarityType,
          similarityWeight: raw.similarityHint.similarityWeight,
          similarityScorePct: raw.similarityHint.similarityScorePct,
          similarityLabel: raw.similarityHint.similarityLabel,
        }
      : classifyProductSimilarity(raw, cat, input.customKeyword);

    const attractivenessScore = round1(
      computeAttractiveness(raw.rating, raw.reviewCount, isChainBrand, hasRatingData) *
        similarity.similarityWeight
    );
    const effKm = effectiveHuffDistanceKm(dist, radiusMeters);
    const gravity = attractivenessScore / Math.pow(effKm, cat.huffDistanceDecay);

    return {
      raw,
      dist,
      bearing,
      compassDirection,
      zone,
      weight,
      isChainBrand,
      matchedChain,
      similarity,
      attractivenessScore,
      gravity,
    };
  });

  const totalCompetitorGravity = intermediate.reduce((sum, x) => sum + x.gravity, 0);
  const totalSystemGravity = totalCompetitorGravity + newEntrantGravity;

  const analyzedCompetitors: AnalyzedCompetitor[] = intermediate.map((item) => {
    const huffCaptureSharePct =
      totalSystemGravity > 0 ? round1((item.gravity / totalSystemGravity) * 100) : 0;

    const isVulnerable = hasRatingData
      ? (item.raw.rating !== null && item.raw.rating < 4.2) || item.raw.reviewCount < 30
      : false;

    const threatReasons: string[] = [];
    if (item.zone === 'inti') {
      threatReasons.push(`Berada di Zona Kanibal Langsung (${item.dist}m)`);
    }
    if (item.isChainBrand) {
      threatReasons.push(`Jaringan/Franchise Nasional (${item.matchedChain})`);
    }
    if (item.raw.rating !== null && item.raw.rating >= 4.5 && item.raw.reviewCount >= 150) {
      threatReasons.push(`Incumbent kuat (${item.raw.rating.toFixed(1)}★ · ${item.raw.reviewCount.toLocaleString('id-ID')} ulasan)`);
    } else if (item.raw.reviewCount >= 500) {
      threatReasons.push(`Volume trafik tinggi (${item.raw.reviewCount.toLocaleString('id-ID')} ulasan)`);
    }
    if (isVulnerable) {
      threatReasons.push('Pesaing rentan (rating < 4,2★ atau ulasan minim)');
    }
    if (threatReasons.length === 0) {
      threatReasons.push(`Pesaing aktif di zona ${item.zone} (${item.dist}m)`);
    }

    let threatLevel: ThreatLevel = 'rendah';
    if (
      (item.zone === 'inti' && (item.isChainBrand || item.raw.reviewCount >= 80 || !hasRatingData)) ||
      (item.isChainBrand && item.dist <= r2Limit) ||
      huffCaptureSharePct >= 14 ||
      (item.raw.rating !== null && item.raw.rating >= 4.6 && item.raw.reviewCount >= 400 && item.dist <= r2Limit)
    ) {
      threatLevel = 'tinggi';
    } else if (
      item.zone === 'inti' ||
      item.zone === 'primer' ||
      item.isChainBrand ||
      huffCaptureSharePct >= 6
    ) {
      threatLevel = 'sedang';
    }

    return {
      ...item.raw,
      distanceMeters: item.dist,
      bearingDegrees: Math.round(item.bearing),
      compassDirection: item.compassDirection,
      ringZone: item.zone,
      ringWeight: item.weight,
      isChainBrand: item.isChainBrand,
      matchedChain: item.matchedChain,
      attractivenessScore: item.attractivenessScore,
      huffCaptureSharePct,
      threatLevel,
      threatReasons,
      isVulnerable,
      similarityType: item.similarity.similarityType,
      similarityScorePct: item.similarity.similarityScorePct,
      similarityLabel: item.similarity.similarityLabel,
    };
  });

  // Ring Summaries
  const ringConfigs: Array<{ zone: RingZone; label: string; min: number; max: number; mult: number }> = [
    { zone: 'inti', label: `Ring 1 — Zona Kanibal Langsung (0–${fmtDist(r1Limit)})`, min: 0, max: r1Limit, mult: 3.0 },
    { zone: 'primer', label: `Ring 2 — Zona Persaingan Primer (${fmtDist(r1Limit)}–${fmtDist(r2Limit)})`, min: r1Limit, max: r2Limit, mult: 1.8 },
    { zone: 'sekunder', label: `Ring 3 — Zona Spillover & Online (${fmtDist(r2Limit)}–${fmtDist(radiusMeters)})`, min: r2Limit, max: radiusMeters, mult: 1.0 },
  ];

  const rings: RingSummary[] = ringConfigs.map((rc) => {
    const subset = analyzedCompetitors.filter((c) => c.ringZone === rc.zone);
    const rated = subset.filter((c) => c.rating !== null);
    const avgRating =
      rated.length > 0
        ? Number((rated.reduce((s, c) => s + (c.rating ?? 0), 0) / rated.length).toFixed(2))
        : null;
    return {
      zone: rc.zone,
      label: rc.label,
      minMeters: rc.min,
      maxMeters: rc.max,
      weightMultiplier: rc.mult,
      count: subset.length,
      chainCount: subset.filter((c) => c.isChainBrand).length,
      avgRating,
      totalReviews: subset.reduce((s, c) => s + c.reviewCount, 0),
    };
  });

  // Aggregate core metrics (weighing similar/substitute products proportionally by similarityScorePct)
  const effectiveCompetitorCount = round1(
    analyzedCompetitors.reduce(
      (sum, c) => sum + c.ringWeight * (c.similarityScorePct / 100) * (c.isChainBrand ? 1.25 : 1.0),
      0
    )
  );
  const expectedCapacity = effectiveSaturationCapacity(areaKm2, cat.saturationThresholdPerKm2);
  let saturationRatio = Number((effectiveCompetitorCount / expectedCapacity).toFixed(2));

  // Micro-Catchment Core Safeguard: on wide radii (> microCatchmentRadiusMeters, e.g. 5-25 km for Minuman & Es Krim),
  // evaluate crowding strictly inside the business's real micro-catchment so a huge radius never creates fake Blue Ocean!
  const isWideForCategory = radiusMeters > cat.microCatchmentRadiusMeters;
  let microCoreApplied = false;
  let microCoreCount = 0;
  if (isWideForCategory) {
    const microCompetitors = analyzedCompetitors.filter(
      (c) => c.distanceMeters <= cat.microCatchmentRadiusMeters
    );
    microCoreCount = microCompetitors.length;
    if (microCoreCount > 0) {
      const microAreaKm2 = Math.PI * Math.pow(cat.microCatchmentRadiusMeters / 1000, 2);
      const microCap = effectiveSaturationCapacity(microAreaKm2, cat.saturationThresholdPerKm2);
      const microEff = microCompetitors.reduce((sum, c) => {
        const mz = getRingZone(c.distanceMeters, cat.microCatchmentRadiusMeters);
        return sum + mz.weight * (c.similarityScorePct / 100) * (c.isChainBrand ? 1.25 : 1.0);
      }, 0);
      const microSat = Number((microEff / microCap).toFixed(2));
      if (microSat > saturationRatio) {
        saturationRatio = microSat;
        microCoreApplied = true;
      }
    }
  }
  const nearestCompetitorMeters =
    analyzedCompetitors.length > 0 ? analyzedCompetitors[0].distanceMeters : null;
  const chainCompetitorCount = analyzedCompetitors.filter((c) => c.isChainBrand).length;
  const vulnerableCompetitorCount = analyzedCompetitors.filter((c) => c.isVulnerable).length;
  const ratedAll = analyzedCompetitors.filter((c) => c.rating !== null);
  const averageCompetitorRating =
    ratedAll.length > 0
      ? Number((ratedAll.reduce((s, c) => s + (c.rating ?? 0), 0) / ratedAll.length).toFixed(2))
      : null;
  const totalMarketReviews = analyzedCompetitors.reduce((s, c) => s + c.reviewCount, 0);

  const estimatedNewEntrantSharePct =
    totalSystemGravity > 0 ? round1((newEntrantGravity / totalSystemGravity) * 100) : 100;

  // HHI concentration across existing competitors (0 - 10,000)
  const hhiConcentration =
    totalCompetitorGravity > 0
      ? Math.round(
          intermediate.reduce((sum, x) => {
            const sharePct = (x.gravity / totalCompetitorGravity) * 100;
            return sum + sharePct * sharePct;
          }, 0)
        )
      : 0;

  // =========================================================================
  // 6 WEIGHTED EXPERT PARAMETERS
  // =========================================================================

  // P1: Spatial Density & Buffer Ring Pressure (Weight: 25%)
  const densityPenalty = clamp((1 - Math.exp(-saturationRatio * 0.72)) * 90, 0, 90);
  const proximityPenalty =
    nearestCompetitorMeters !== null && nearestCompetitorMeters < cat.minSafeDistanceMeters
      ? clamp(((cat.minSafeDistanceMeters - nearestCompetitorMeters) / cat.minSafeDistanceMeters) * 20, 5, 20)
      : 0;
  const p1Score = Math.round(clamp(100 - densityPenalty - proximityPenalty, 6, 98));

  const p1: ParameterBreakdown = {
    id: 'spatial_density',
    name: 'Kepadatan Pesaing & Tekanan Ring Jarak',
    shortName: 'Kepadatan Spasial',
    weightPct: 25,
    score: p1Score,
    weightedContribution: round1(p1Score * 0.25),
    status: scoreToStatus(p1Score),
    headlineMetric: `${analyzedCompetitors.length} pesaing (${effectiveCompetitorCount} efektif)`,
    explanation:
      analyzedCompetitors.length === 0
        ? `Belum ditemukan pesaing yang cocok dalam radius ${radiusMeters} m. Tekanan persaingan belum dapat dipastikan.`
        : `Rasio saturasi ${saturationRatio}x dari ambang sehat kategori (${cat.saturationThresholdPerKm2} unit efektif/km²). Terdapat ${rings[0].count} pesaing di Ring 1 (kanibal langsung ≤${r1Limit}m)${
            nearestCompetitorMeters !== null
              ? ` dengan jarak pesaing terdekat ${nearestCompetitorMeters}m (batas aman ≥${cat.minSafeDistanceMeters}m).`
              : '.'
          }`,
    formulaSummary: `N_eff = 3.0×R1 + 1.8×R2 + 1.0×R3 (×1.25 untuk jaringan nasional); Rasio Saturasi = N_eff / (Luas ${areaKm2} km² × ${cat.saturationThresholdPerKm2})`,
    details: [
      { label: 'Ring 1 (Kanibal Langsung)', value: `${rings[0].count} bisnis (≤ ${fmtDist(r1Limit)})` },
      { label: 'Ring 2 (Primer)', value: `${rings[1].count} bisnis (${fmtDist(r1Limit)}–${fmtDist(r2Limit)})` },
      { label: 'Ring 3 (Sekunder)', value: `${rings[2].count} bisnis (${fmtDist(r2Limit)}–${fmtDist(radiusMeters)})` },
      { label: 'Rasio Saturasi Area', value: `${saturationRatio}x ambang batas` },
    ],
  };

  // P2: Incumbent Dominance & Huff Gravity Capture (Weight: 22%)
  const highThreatCount = analyzedCompetitors.filter((c) => c.threatLevel === 'tinggi').length;
  const shareScore = clamp(12 + Math.sqrt(Math.max(0, estimatedNewEntrantSharePct)) * 9.8, 10, 96);
  const chainPenalty = Math.min(26, chainCompetitorCount * 7.5);
  const giantPenalty = Math.min(20, analyzedCompetitors.filter((c) => c.reviewCount >= 800 && (c.rating ?? 0) >= 4.5).length * 8);
  const p2Score = Math.round(clamp(shareScore - chainPenalty * 0.55 - giantPenalty * 0.5 + (analyzedCompetitors.length === 0 ? 12 : 0), 8, 96));

  const p2: ParameterBreakdown = {
    id: 'incumbent_dominance',
    name: 'Dominasi Incumbent & Model Gravitasi Huff',
    shortName: 'Dominasi Incumbent',
    weightPct: 22,
    score: p2Score,
    weightedContribution: round1(p2Score * 0.22),
    status: scoreToStatus(p2Score),
    headlineMetric: `Est. pangsa masuk ${estimatedNewEntrantSharePct}%`,
    explanation:
      analyzedCompetitors.length === 0
        ? 'Data pesaing belum cukup untuk memperkirakan dominasi pasar.'
        : `Berdasarkan Model Gravitasi Huff (peluruhan jarak λ=${cat.huffDistanceDecay}), pemain baru diperkirakan meraih ${estimatedNewEntrantSharePct}% pangsa awal. Terdeteksi ${chainCompetitorCount} jaringan/franchise nasional dan ${highThreatCount} kompetitor berstatus ancaman tinggi.`,
    formulaSummary: `Pangsa Baru = G_baru / (G_baru + Σ [Rating^1.5 × (1 + ln(1+Ulasan)) × Brand / (Jarak + 0.12km)^${cat.huffDistanceDecay}])`,
    details: [
      { label: 'Simulasi pangsa Masuk (Huff)', value: `${estimatedNewEntrantSharePct}%` },
      { label: 'Jaringan / Franchise Nasional', value: `${chainCompetitorCount} gerai` },
      { label: 'Kompetitor Ancaman Tinggi', value: `${highThreatCount} bisnis` },
      { label: 'Konsentrasi Pasar (HHI)', value: `${hhiConcentration.toLocaleString('id-ID')} / 10.000` },
    ],
  };

  // P3: Quality Vulnerability Gap (Weight: 18%)
  const vulnerableRatio =
    analyzedCompetitors.length > 0 ? vulnerableCompetitorCount / analyzedCompetitors.length : 0;
  let p3Score = 70;
  if (!hasRatingData) {
    p3Score = analyzedCompetitors.length <= 3 ? 72 : 58;
  } else if (analyzedCompetitors.length === 0) {
    p3Score = 78;
  } else {
    const ratingHeadroom = averageCompetitorRating !== null ? clamp((4.85 - averageCompetitorRating) * 70, 8, 65) : 35;
    const vulnBoost = vulnerableRatio * 45;
    p3Score = Math.round(clamp(28 + ratingHeadroom * 0.72 + vulnBoost, 16, 94));
  }

  const p3: ParameterBreakdown = {
    id: 'quality_gap',
    name: 'Celah Kualitas & Kerentanan Pesaing',
    shortName: 'Celah Kualitas',
    weightPct: 18,
    score: p3Score,
    weightedContribution: round1(p3Score * 0.18),
    status: scoreToStatus(p3Score),
    headlineMetric:
      averageCompetitorRating !== null
        ? `Rata-rata ${averageCompetitorRating.toFixed(2)}★ (${vulnerableCompetitorCount} rentan)`
        : 'Data rating terbatas',
    explanation: !hasRatingData
      ? 'Sumber data saat ini (OpenStreetMap) tidak menyimpan rating ulasan Google Maps, sehingga skor celah kualitas menggunakan estimasi netral.'
      : analyzedCompetitors.length === 0
        ? 'Tidak ada standar kualitas pembanding dari kompetitor langsung; ruang terbuka untuk membangun benchmark kualitas pertama.'
        : averageCompetitorRating !== null && averageCompetitorRating >= 4.6
          ? `Standar layanan pesaing sudah sangat tinggi (rata-rata ${averageCompetitorRating.toFixed(2)}★). Hanya ${Math.round(vulnerableRatio * 100)}% pesaing yang tergolong rentan—butuh eksekusi produk di atas rata-rata.`
          : `Terdapat celah kualitas yang dapat dimanfaatkan: ${vulnerableCompetitorCount} dari ${analyzedCompetitors.length} pesaing (${Math.round(vulnerableRatio * 100)}%) memiliki rating < 4,2★ atau ulasan masih di bawah 30.`,
    formulaSummary: `Skor Celah = Headroom terhadap 4.85★ + Proporsi Pesaing Rentan (Rating < 4.2★ atau Ulasan < 30)`,
    details: [
      {
        label: 'Rata-rata Rating Pesaing',
        value: averageCompetitorRating !== null ? `${averageCompetitorRating.toFixed(2)} ★` : 'Tidak tersedia',
      },
      {
        label: 'Pesaing Rentan (<4,2★ / <30 ulasan)',
        value: hasRatingData ? `${vulnerableCompetitorCount} (${Math.round(vulnerableRatio * 100)}%)` : 'N/A',
      },
      {
        label: 'Rating Tertinggi di Radius',
        value:
          ratedAll.length > 0
            ? `${Math.max(...ratedAll.map((r) => r.rating ?? 0)).toFixed(1)} ★`
            : 'N/A',
      },
      {
        label: 'Rating Terendah di Radius',
        value:
          ratedAll.length > 0
            ? `${Math.min(...ratedAll.map((r) => r.rating ?? 5)).toFixed(1)} ★`
            : 'N/A',
      },
    ],
  };

  // P4: Demand Signal & Market Validation (Weight: 15%)
  const idealAnchorCount = anchors.filter((a) => a.isIdealForBusiness).length;
  let p4Score = 55;
  if (hasRatingData) {
    const demandRatio = totalMarketReviews / cat.validatedDemandReviewTarget;
    if (analyzedCompetitors.length === 0) {
      // Distinguish True Blue Ocean vs Ghost Zone!
      p4Score = idealAnchorCount >= 4 ? 76 : idealAnchorCount >= 2 ? 60 : 42;
    } else if (demandRatio >= 0.35 && demandRatio <= 2.5) {
      // Sweet spot: strong proven demand without extreme hyper-crowding
      p4Score = Math.round(clamp(68 + Math.min(26, demandRatio * 22), 62, 94));
    } else if (demandRatio > 2.5) {
      // Huge demand hotspot (proven willingness to pay)
      p4Score = 88;
    } else {
      // Very low review volume despite competitors existing -> weak local demand signal
      p4Score = Math.round(clamp(38 + demandRatio * 80 + idealAnchorCount * 2.5, 34, 72));
    }
  } else {
    p4Score = Math.round(clamp(45 + anchors.length * 1.4 + Math.min(18, analyzedCompetitors.length * 2.5), 40, 82));
  }

  const avgReviewsPerShop =
    analyzedCompetitors.length > 0 ? Math.round(totalMarketReviews / analyzedCompetitors.length) : 0;

  const p4: ParameterBreakdown = {
    id: 'demand_validation',
    name: 'Validasi Permintaan & Daya Serap Pasar',
    shortName: 'Validasi Permintaan',
    weightPct: 15,
    score: p4Score,
    weightedContribution: round1(p4Score * 0.15),
    status: scoreToStatus(p4Score),
    headlineMetric: hasRatingData
      ? `${totalMarketReviews.toLocaleString('id-ID')} total ulasan pasar`
      : `${anchors.length} titik aktivitas sekitar`,
    explanation:
      analyzedCompetitors.length === 0 && idealAnchorCount < 3
        ? 'Waspada "False Blue Ocean": tidak ada pesaing sekaligus aktivitas komersial/anchor terdeteksi minim. Pastikan daya beli & lalu lintas riil dengan survei lapangan.'
        : hasRatingData
          ? `Volume ${totalMarketReviews.toLocaleString('id-ID')} ulasan (rata-rata ${avgReviewsPerShop.toLocaleString('id-ID')} ulasan/gerai) menunjukkan ${
              totalMarketReviews >= cat.validatedDemandReviewTarget * 0.5
                ? 'permintaan pasar sudah tervalidasi kuat dengan trafik pelanggan aktif.'
                : 'permintaan masih berkembang atau pasar bertumpu pada pelanggan lokal berulang.'
            }`
          : `Terdeteksi ${anchors.length} titik fasilitas publik & komersial di sekitar lokasi sebagai indikator pergerakan pengunjung.`,
    formulaSummary: `Indeks Permintaan = Total Ulasan Pasar (${totalMarketReviews.toLocaleString('id-ID')}) ÷ Benchmark Kategori (${cat.validatedDemandReviewTarget.toLocaleString('id-ID')} ulasan) + Koreksi Zona Sepi`,
    details: [
      { label: 'Total Ulasan Pesaing', value: hasRatingData ? totalMarketReviews.toLocaleString('id-ID') : 'N/A (OSM)' },
      { label: 'Rata-rata Ulasan / Gerai', value: hasRatingData ? `${avgReviewsPerShop.toLocaleString('id-ID')} ulasan` : 'N/A' },
      { label: 'Benchmark Permintaan', value: `${cat.validatedDemandReviewTarget.toLocaleString('id-ID')} ulasan` },
      { label: 'Sensitivitas Delivery', value: cat.deliverySensitivity },
    ],
  };

  // P5: Traffic Generators & Complementary Anchors (Weight: 12%)
  const closeIdealAnchors = anchors.filter((a) => a.isIdealForBusiness && a.distanceMeters <= Math.max(500, r2Limit));
  const anchorRawPoints =
    closeIdealAnchors.length * 10 +
    (idealAnchorCount - closeIdealAnchors.length) * 5 +
    (anchors.length - idealAnchorCount) * 2;
  const p5Score = input.anchorFetchUnavailable
    ? 55
    : Math.round(clamp(26 + Math.min(70, anchorRawPoints * 0.85), 26, 96));

  const p5: ParameterBreakdown = {
    id: 'traffic_anchors',
    name: 'Ekosistem Generator Trafik & Anchor POI',
    shortName: 'Generator Trafik',
    weightPct: 12,
    score: p5Score,
    weightedContribution: round1(p5Score * 0.12),
    status: scoreToStatus(p5Score),
    headlineMetric: input.anchorFetchUnavailable
      ? 'Estimasi netral (server POI sibuk)'
      : `${idealAnchorCount} anchor ideal (${anchors.length} total)`,
    explanation: input.anchorFetchUnavailable
      ? 'Server geospasial POI sedang padat sementara sehingga parameter generator trafik diberi nilai netral (55/100) agar tidak mendistorsi skor lokasi Anda.'
      : idealAnchorCount >= 6
        ? `Sangat kuat: terdapat ${idealAnchorCount} generator trafik ideal (termasuk ${closeIdealAnchors.length} titik dekat ≤${Math.max(500, r2Limit)}m) yang memasok arus pengunjung alami untuk ${cat.shortLabel}.`
        : idealAnchorCount >= 2
          ? `Cukup baik: ditemukan ${idealAnchorCount} titik pembangkit trafik yang cocok di sekitar lokasi, mendukung visibilitas harian.`
          : 'Titik anchor besar (kampus, stasiun, perkantoran, mall) relatif minim di peta geospasial sekitar area ini; strategi akuisisi online/komunitas akan krusial.',
    formulaSummary: `Skor Anchor = 26 + min(70, 0.85 × [10×AnchorIdealDekat + 5×AnchorIdealJauh + 2×AnchorUmum])`,
    details: [
      { label: 'Anchor Ideal Terdeteksi', value: `${idealAnchorCount} titik` },
      { label: 'Anchor Ideal Jarak Dekat', value: `${closeIdealAnchors.length} titik (≤${Math.max(500, r2Limit)}m)` },
      { label: 'Total Fasilitas Sekitar', value: `${anchors.length} POI` },
      {
        label: 'Anchor Terdekat',
        value: anchors[0] ? `${anchors[0].name} (${anchors[0].distanceMeters}m)` : 'Belum terdata',
      },
    ],
  };

  // P6: Segment Fit, Operating Hours Gap & Rent Headroom (Weight: 8%)
  const lateClosers = analyzedCompetitors.filter((c) => c.closesLate || c.is24Hours).length;
  const lateShare = analyzedCompetitors.length > 0 ? lateClosers / analyzedCompetitors.length : 0;
  const targetTierNum = targetPriceTier === 'ekonomis' ? 1 : targetPriceTier === 'menengah' ? 2 : 3;
  const priceTagged = analyzedCompetitors.filter((c) => c.priceLevel !== null);
  const sameTierCount = priceTagged.filter((c) => {
    if (targetTierNum === 1) return c.priceLevel === 1;
    if (targetTierNum === 2) return c.priceLevel === 2;
    return (c.priceLevel ?? 0) >= 3;
  }).length;
  const sameTierCrowding = priceTagged.length > 0 ? sameTierCount / priceTagged.length : 0.45;

  let rentAdjustment = 0;
  let rentNote = 'Estimasi sewa tidak diisi';
  if (monthlyRentBudgetIdr && monthlyRentBudgetIdr > 0) {
    if (monthlyRentBudgetIdr >= 25_000_000 && saturationRatio > 1.2) {
      rentAdjustment = -10;
      rentNote = `Sewa tinggi (Rp${(monthlyRentBudgetIdr / 1_000_000).toFixed(1)} jt/bln) di zona jenuh mempersempit BEP`;
    } else if (monthlyRentBudgetIdr <= 8_000_000) {
      rentAdjustment = 8;
      rentNote = `Sewa efisien (Rp${(monthlyRentBudgetIdr / 1_000_000).toFixed(1)} jt/bln) menjaga bantalan margin`;
    } else {
      rentNote = `Sewa moderat (Rp${(monthlyRentBudgetIdr / 1_000_000).toFixed(1)} jt/bln)`;
    }
  }

  const hoursBonus = analyzedCompetitors.length > 0 && lateShare < 0.25 ? 12 : 4;
  const p6Score = Math.round(
    clamp(74 - sameTierCrowding * 28 + hoursBonus + rentAdjustment, 25, 95)
  );

  const p6: ParameterBreakdown = {
    id: 'segment_margin_fit',
    name: 'Kesesuaian Segmen Harga, Jam Operasional & Margin',
    shortName: 'Segmen & Margin',
    weightPct: 8,
    score: p6Score,
    weightedContribution: round1(p6Score * 0.08),
    status: scoreToStatus(p6Score),
    headlineMetric: `Segmen ${targetPriceTier} · ${lateClosers} buka malam`,
    explanation: `${
      priceTagged.length > 0
        ? `${Math.round(sameTierCrowding * 100)}% pesaing berlabel harga bermain di kelas ${targetPriceTier}.`
        : `Penyesuaian terhadap target segmen ${targetPriceTier} dan struktur pasar lokal.`
    } ${
      lateShare < 0.25 && analyzedCompetitors.length >= 3
        ? 'Terlihat celah jam operasional malam/dini hari karena mayoritas pesaing tutup lebih awal.'
        : 'Jam operasional pesaing relatif aktif hingga malam.'
    } ${rentNote}.`,
    formulaSummary: `Skor Segmen = 74 − (28 × Kepadatan Kelas Harga Sama) + Bonus Celah Jam Buka + Faktor Efisiensi Sewa`,
    details: [
      { label: 'Target Kelas Harga', value: targetPriceTier.charAt(0).toUpperCase() + targetPriceTier.slice(1) },
      { label: 'Pesaing Buka Malam / 24 Jam', value: `${lateClosers} dari ${analyzedCompetitors.length} gerai` },
      { label: 'Rentang Ticket Khas', value: cat.typicalTicketIdr },
      { label: 'Catatan Biaya Sewa', value: rentNote },
    ],
  };

  const parameters: ParameterBreakdown[] = [p1, p2, p3, p4, p5, p6];

  // Anti-Survivorship Bias / Market Churn Report
  const totalClosedInRadius = closedCompetitors.length;
  const closedRing1Count = closedCompetitors.filter((c) => c.ringZone === 'inti').length;
  const closedChainCount = closedCompetitors.filter((c) => c.isChainBrand).length;
  const churnRatePct =
    totalClosedInRadius > 0
      ? Math.round((totalClosedInRadius / (analyzedCompetitors.length + totalClosedInRadius)) * 100)
      : 0;

  const churnRiskLevel: MarketChurnReport['riskLevel'] =
    closedRing1Count >= 2 ||
    closedChainCount >= 1 ||
    (totalClosedInRadius >= 3 && churnRatePct >= 25)
      ? 'tinggi'
      : totalClosedInRadius >= 1
        ? 'waspada'
        : 'aman';

  const feasibilityPenaltyPoints =
    totalClosedInRadius === 0
      ? 0
      : clamp(
          closedRing1Count * 5 +
            (totalClosedInRadius - closedRing1Count) * 2 +
            closedChainCount * 4,
          2,
          16
        );

  const churnHeadline =
    totalClosedInRadius > 0
      ? `Terdeteksi ${totalClosedInRadius} gerai sejenis berstatus Tutup Permanen (${closedRing1Count} di Ring 1 · proporsi tutup ${churnRatePct}%)`
      : '0 listing berstatus "Tutup permanen" muncul di hasil Google Maps';

  const churnTransparencyNote =
    totalClosedInRadius > 0
      ? `Untuk mencegah survivorship bias (jebakan "bekas kuburan bisnis" yang tampak seperti Blue Ocean), Skor Kelayakan dikoreksi −${feasibilityPenaltyPoints} poin.${
          closedChainCount > 0
            ? ` Perhatian khusus: ${closedChainCount} di antaranya adalah cabang jaringan/franchise nasional — wajib telusuri penyebab tutupnya (sewa, parkir, akses jalan, atau daya beli) sebelum menyewa ruko.`
            : ' Telusuri penyebab gerai terdahulu tutup (salah manajemen, sewa terlalu mahal, atau memang lokasi sepi) saat survei lapangan.'
        }`
      : 'Transparansi Data (Survivorship Bias): Google Maps hanya menampilkan gerai tutup yang profilnya masih aktif berlabel "Tutup permanen". Gerai yang telah dihapus total oleh pemilik atau diturunkan peringkatnya tidak otomatis tercatat — terutama jika area terlihat longgar, tetap cek ruko kosong & riwayat usaha sejenis radius 500m–1 km di lapangan.';

  const marketChurn: MarketChurnReport = {
    totalClosedInRadius,
    closedRing1Count,
    closedChainCount,
    churnRatePct,
    riskLevel: churnRiskLevel,
    feasibilityPenaltyPoints,
    headline: churnHeadline,
    transparencyNote: churnTransparencyNote,
    closedCompetitors,
  };

  // Overall Location Feasibility Score (SKL) 0-100 with transparent Survivorship-Bias correction
  const rawFeasibilityScore = parameters.reduce((sum, p) => sum + p.score * (p.weightPct / 100), 0);
  const feasibilityScore = Math.round(clamp(rawFeasibilityScore - feasibilityPenaltyPoints, 5, 98));

  const feasibilityGrade: AssessmentResult['feasibilityGrade'] =
    feasibilityScore >= 82
      ? 'A'
      : feasibilityScore >= 74
        ? 'B+'
        : feasibilityScore >= 65
          ? 'B'
          : feasibilityScore >= 56
            ? 'C+'
            : feasibilityScore >= 46
              ? 'C'
              : feasibilityScore >= 34
                ? 'D'
                : 'E';

  // Market Cannibalization Index (MCI) 0-100 poin (computed on ACTIVE competitors only)
  const { mci: baseMci } = computeCannibalizationForPoint(
    lat,
    lng,
    radiusMeters,
    activeRawCompetitors,
    cat,
    hasRatingData,
    input.customKeyword,
    includeSimilar
  );
  // Adjust slightly if competitor quality is very weak (easier to win customers without destructive cannibalization)
  const qualityRelief = hasRatingData && vulnerableRatio >= 0.45 ? -6 : 0;
  const cannibalizationIndex = clamp(baseMci + qualityRelief, 2, 98);

  const cannibalizationLevel: AssessmentResult['cannibalizationLevel'] =
    cannibalizationIndex <= 25
      ? 'Rendah (Blue Ocean)'
      : cannibalizationIndex <= 45
        ? 'Terkendali'
        : cannibalizationIndex <= 65
          ? 'Sedang–Tinggi'
          : cannibalizationIndex <= 82
            ? 'Tinggi (Red Ocean)'
            : 'Kritis (Jenuh Ekstrem)';

  const quality = assessEvidence(input.provenance.scanStatus, analyzedCompetitors.length,
    totalMarketReviews > 0 || anchors.some(a => a.isIdealForBusiness && a.distanceMeters <= radiusMeters));
  const ready = quality.status === 'ready';

  // Spatial Sweet-Spot Micro-Relocation Finder (8 compass directions on ACTIVE competitors)
  const shiftMeters = Math.min(r1Limit, 5000);
  const sweetSpots: SweetSpotCandidate[] = !ready ? [] : [0, 45, 90, 135, 180, 225, 270, 315]
    .map((deg) => {
      const dest = destinationPoint(lat, lng, shiftMeters, deg);
      const evalPt = computeCannibalizationForPoint(
        dest.lat,
        dest.lng,
        radiusMeters,
        activeRawCompetitors,
        cat,
        hasRatingData,
        input.customKeyword,
        includeSimilar
      );
      const delta = evalPt.mci - cannibalizationIndex;
      const dir = bearingToCompassId(deg);
      return {
        direction: dir,
        bearingDegrees: deg,
        shiftMeters,
        lat: dest.lat,
        lng: dest.lng,
        estimatedCannibalizationIndex: evalPt.mci,
        cannibalizationDelta: delta,
        nearbyRing1Count: evalPt.ring1Count,
        recommendationNote:
          delta <= -12
            ? `Menggeser ${shiftMeters}m ke arah ${dir} berpotensi menurunkan risiko kanibalisasi hingga ${Math.abs(delta)} poin.`
            : delta < 0
              ? `Penurunan risiko moderat (${Math.abs(delta)} poin) dengan ${evalPt.ring1Count} pesaing di Ring 1.`
              : `Kepadatan relatif setara atau lebih padat ke arah ${dir}.`,
      };
    })
    .sort((a, b) => a.estimatedCannibalizationIndex - b.estimatedCannibalizationIndex)
    .slice(0, 3);

  // Build Actionable Expert Strategic Playbook
  const playbook: StrategicPlaybook = !ready ? {
    decisionBadge: 'DATA BELUM CUKUP',
    executiveSummary: quality.reason + ' Skor, pangsa pasar dan proyeksi penjualan ditahan. Kalkulator BEP manual tetap tersedia.',
    cannibalizationDiagnosis: quality.reason,
    swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] },
    antiCannibalizationTactics: [],
    idealMinDistanceFromTopCompetitor: 0,
  } : buildStrategicPlaybook({
    cat,
    businessLabel:
      cat.id === 'custom' && input.customKeyword?.trim() ? input.customKeyword.trim() : cat.label,
    locationDisplayName: input.locationDisplayName,
    feasibilityScore,
    cannibalizationIndex,
    saturationRatio,
    rings,
    analyzedCompetitors,
    marketChurn,
    anchors,
    sweetSpots,
    targetPriceTier,
    nearestCompetitorMeters,
    vulnerableCompetitorCount,
    chainCompetitorCount,
    averageCompetitorRating,
    totalMarketReviews,
    lateClosers,
    hasRatingData,
  });

  const wideMicroNotes =
    isWideForCategory && (cat.isImpulseMicroBusiness || microCoreApplied)
      ? [
          `Kalibrasi Radius Mikro (${cat.shortLabel}): Radius pemindaian ${(radiusMeters / 1000)
            .toFixed(1)
            .replace('.', ',')} km melebihi jangkauan impulsif efektif kategori ini (≤${(
            cat.microCatchmentRadiusMeters / 1000
          )
            .toFixed(1)
            .replace('.', ',')} km). ${
            microCoreApplied
              ? `Rasio saturasi (${saturationRatio}x) dikalibrasi otomatis pada ${microCoreCount} pesaing di zona mikro inti ≤${(
                  cat.microCatchmentRadiusMeters / 1000
                )
                  .toFixed(1)
                  .replace('.', ',')} km agar tidak terdistorsi luas area.`
              : `Untuk keputusan sewa final, disarankan memindai ulang di radius 1–1,5 km agar kepadatan mikro jalan/komplek terbaca penuh.`
          }`,
        ]
      : [];

  return {
    id: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join(''),
    businessNameLabel:
      cat.id === 'custom' && input.customKeyword?.trim() ? input.customKeyword.trim() : cat.label,
    businessCategoryId: cat.id,
    searchKeyword: input.provenance.searchQueryUsed,
    location: {
      query: input.locationQuery,
      displayName: input.locationDisplayName,
      lat,
      lng,
      radiusMeters,
      areaKm2,
    },
    targetPriceTier,
    monthlyRentBudgetIdr,
    quality,
    modelVersion: '3.0',
    feasibilityScore: ready ? feasibilityScore : null,
    feasibilityGrade: ready ? feasibilityGrade : null,
    cannibalizationIndex: ready ? cannibalizationIndex : null,
    cannibalizationLevel: ready ? cannibalizationLevel : null,
    estimatedNewEntrantSharePct: ready ? estimatedNewEntrantSharePct : null,
    hhiConcentration: ready ? hhiConcentration : null,
    effectiveCompetitorCount,
    saturationRatio: ready ? saturationRatio : null,
    nearestCompetitorMeters,
    vulnerableCompetitorCount,
    averageCompetitorRating,
    totalMarketReviews,
    chainCompetitorCount,
    parameters: ready ? parameters : [],
    rings,
    competitors: ready ? analyzedCompetitors : analyzedCompetitors.map(c => ({ ...c, huffCaptureSharePct: null })),
    marketChurn,
    anchors,
    sweetSpots,
    playbook,
    provenance: {
      ...input.provenance,
      originalKeyword: input.customKeyword ?? '',
      includeSimilarProducts: includeSimilar,
      rawWithinRadius: rawCompetitors.filter(c => haversineMeters(lat, lng, c.lat, c.lng) <= radiusMeters).length,
      notes: [...input.provenance.notes, ...wideMicroNotes],
      totalWithinRadius: analyzedCompetitors.length,
    },
  };
}

function buildStrategicPlaybook(ctx: {
  cat: BusinessCategoryConfig;
  businessLabel: string;
  locationDisplayName: string;
  feasibilityScore: number;
  cannibalizationIndex: number;
  saturationRatio: number;
  rings: RingSummary[];
  analyzedCompetitors: AnalyzedCompetitor[];
  marketChurn: MarketChurnReport;
  anchors: AnchorPOI[];
  sweetSpots: SweetSpotCandidate[];
  targetPriceTier: PriceTier;
  nearestCompetitorMeters: number | null;
  vulnerableCompetitorCount: number;
  chainCompetitorCount: number;
  averageCompetitorRating: number | null;
  totalMarketReviews: number;
  lateClosers: number;
  hasRatingData: boolean;
}): StrategicPlaybook {
  const {
    cat,
    businessLabel,
    feasibilityScore,
    cannibalizationIndex,
    rings,
    analyzedCompetitors,
    marketChurn,
    anchors,
    sweetSpots,
    nearestCompetitorMeters,
    vulnerableCompetitorCount,
    chainCompetitorCount,
    averageCompetitorRating,
    lateClosers,
    hasRatingData,
  } = ctx;

  const topCompetitor = [...analyzedCompetitors].sort(
    (a, b) => (b.huffCaptureSharePct ?? 0) - (a.huffCaptureSharePct ?? 0)
  )[0];
  const idealAnchors = anchors.filter((a) => a.isIdealForBusiness);

  let decisionBadge: StrategicPlaybook['decisionBadge'];
  if (feasibilityScore >= 74 && cannibalizationIndex <= 45 && marketChurn.riskLevel !== 'tinggi') {
    decisionBadge = 'LAYAK EKSEKUSI';
  } else if (feasibilityScore >= 60 && cannibalizationIndex <= 64) {
    decisionBadge = 'LAYAK DENGAN DIFERENSIASI';
  } else if (feasibilityScore >= 48 && cannibalizationIndex <= 74) {
    decisionBadge = 'WASPADA KETAT';
  } else if (sweetSpots[0] && sweetSpots[0].cannibalizationDelta <= -10) {
    decisionBadge = 'GESER LOKASI';
  } else {
    decisionBadge = 'HINDARI ZONA MERAH';
  }

  const churnSuffix =
    marketChurn.totalClosedInRadius > 0
      ? ` Catatan transparansi: terdeteksi ${marketChurn.totalClosedInRadius} gerai sejenis berstatus Tutup Permanen (skor telah dikoreksi −${marketChurn.feasibilityPenaltyPoints} poin untuk mencegah bias Blue Ocean semu).`
      : '';

  const executiveSummary =
    (analyzedCompetitors.length === 0
      ? `Pemindaian belum menemukan pesaing aktif yang cocok untuk ${businessLabel}. Skor dan pangsa pasar belum dapat diandalkan. Periksa kata kunci, radius, dan kondisi lapangan sebelum mengambil keputusan.`
      : `Skor kelayakan titik ini berada di angka ${feasibilityScore}/100 dengan Indeks Kanibalisasi Pasar ${cannibalizationIndex}/100 (${
          rings[0].count
        } pesaing aktif berada di Ring 1 ≤${rings[0].maxMeters}m). ${
          topCompetitor
            ? `Pesaing dengan tarikan pelanggan terkuat adalah ${topCompetitor.name} (${topCompetitor.distanceMeters}m, estimasi serapan ${topCompetitor.huffCaptureSharePct}%${
                topCompetitor.rating ? `, rating ${topCompetitor.rating.toFixed(1)}★` : ''
              }).`
            : ''
        }`) + churnSuffix;

  const cannibalizationDiagnosis =
    cannibalizationIndex >= 70
      ? `Risiko kanibalisasi tinggi: membuka ${businessLabel} dengan konsep standar di titik ini berpotensi memicu perebutan langsung terhadap basis pelanggan yang sama dengan ${rings[0].count} gerai di Ring 1 dan ${rings[1].count} gerai di Ring 2.`
      : cannibalizationIndex >= 46
        ? `Persaingan aktif namun masih memiliki celah masuk: kunci bertahan adalah tidak menjual produk dan harga yang identik dengan pesaing di radius ${rings[0].maxMeters}m.`
        : `Tekanan kanibalisasi tergolong sehat (${cannibalizationIndex}/100). Pasar masih memberi ruang pertumbuhan bagi pendatang baru tanpa harus terjebak perang diskon.`;

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  const opportunities: string[] = [];
  const threats: string[] = [];

  if (rings[0].count <= 1) {
    strengths.push(`Zona inti (≤${rings[0].maxMeters}m) masih bersih (${rings[0].count} pesaing langsung).`);
  } else {
    weaknesses.push(`Terdapat ${rings[0].count} pesaing langsung di zona kanibal ≤${rings[0].maxMeters}m.`);
  }

  if (idealAnchors.length >= 4) {
    strengths.push(`Dikelilingi ${idealAnchors.length} titik pembangkit trafik ideal (mis. ${idealAnchors[0].name}).`);
  } else {
    weaknesses.push('Kepadatan generator trafik utama (kampus/kantor/stasiun) di radius dekat relatif terbatas.');
  }

  if (nearestCompetitorMeters !== null && nearestCompetitorMeters < cat.minSafeDistanceMeters) {
    weaknesses.push(
      `Pesaing terdekat (${analyzedCompetitors[0].name}) hanya berjarak ${nearestCompetitorMeters}m, di bawah jarak aman ideal (${cat.minSafeDistanceMeters}m).`
    );
  } else if (nearestCompetitorMeters !== null) {
    strengths.push(`Jarak aman terjaga: pesaing terdekat berada ${nearestCompetitorMeters}m dari titik usaha.`);
  }

  if (hasRatingData && vulnerableCompetitorCount >= 2) {
    opportunities.push(
      `${vulnerableCompetitorCount} pesaing teridentifikasi rentan (rating <4,2★ atau ulasan minim) — peluang merebut pelanggan lewat kualitas layanan & kebersihan.`
    );
  }
  if (analyzedCompetitors.length >= 3 && lateClosers / analyzedCompetitors.length < 0.25) {
    opportunities.push(
      'Mayoritas pesaing tidak beroperasi hingga larut malam — peluang menangkap pasar shift malam/lembur.'
    );
  }
  if (sweetSpots[0] && sweetSpots[0].cannibalizationDelta <= -8) {
    opportunities.push(
      `Mikro-relokasi ${sweetSpots[0].shiftMeters}m ke arah ${sweetSpots[0].direction} dapat menurunkan indeks kanibalisasi menjadi ${sweetSpots[0].estimatedCannibalizationIndex}/100.`
    );
  }
  if (opportunities.length === 0) {
    opportunities.push('Bangun pembeda produk (signature menu/paket bundling) dan optimasi Google Business Profile sejak minggu pertama.');
  }

  if (marketChurn.totalClosedInRadius > 0) {
    weaknesses.push(
      `Sinyal survivorship bias: ${marketChurn.totalClosedInRadius} gerai sejenis di radius ini berstatus Tutup Permanen (${marketChurn.closedRing1Count} di Ring 1, proporsi tutup ${marketChurn.churnRatePct}%).`
    );
  }
  if (chainCompetitorCount > 0) {
    threats.push(
      `Kehadiran ${chainCompetitorCount} jaringan/franchise nasional yang memiliki kekuatan promo aplikasi & efisiensi modal.`
    );
  }
  if (averageCompetitorRating !== null && averageCompetitorRating >= 4.55) {
    threats.push(`Ekspektasi pelanggan sudah tinggi karena rata-rata rating pesaing mencapai ${averageCompetitorRating.toFixed(2)}★.`);
  }
  if (cat.deliverySensitivity === 'Tinggi') {
    threats.push('Persaingan tidak hanya dari fisik (walk-in), tetapi juga perang diskon & iklan di GoFood/GrabFood/ShopeeFood.');
  }
  if (threats.length === 0) {
    threats.push('Potensi masuknya kompetitor baru jika validasi pasar terlihat ramai tanpa keunggulan loyalitas pelanggan.');
  }

  const tactics: StrategicPlaybook['antiCannibalizationTactics'] = [];

  if (marketChurn.totalClosedInRadius > 0) {
    tactics.push({
      title: `Audit Forensik ${marketChurn.totalClosedInRadius} Gerai Sejenis yang Tutup Permanen`,
      priority: 'Tinggi',
      action: `Sebelum tanda tangan sewa, wawancara tetangga ruko atau cek langsung titik bekas ${marketChurn.closedCompetitors
        .slice(0, 2)
        .map((c) => c.name)
        .join(' & ')} — pastikan penyebab tutupnya (sewa kemahalan/salah kelola vs akses jalan/parkir mati).`,
      impact: 'Mencegah terulangnya kegagalan bisnis yang sama pada lokasi berisiko (market graveyard).',
    });
  }

  if (cannibalizationIndex >= 62 && sweetSpots[0] && sweetSpots[0].cannibalizationDelta <= -8) {
    tactics.push({
      title: `Pertimbangkan Mikro-Relokasi ke Arah ${sweetSpots[0].direction}`,
      priority: 'Tinggi',
      action: `Geser pencarian ruko sejauh ±${sweetSpots[0].shiftMeters}m ke arah ${sweetSpots[0].direction} untuk keluar dari himpitan langsung Ring 1.`,
      impact: `Menurunkan estimasi indeks kanibalisasi dari ${cannibalizationIndex}/100 menjadi ~${sweetSpots[0].estimatedCannibalizationIndex}/100.`,
    });
  }

  if (marketChurn.totalClosedInRadius > 0) {
    weaknesses.push(
      `Sinyal survivorship bias: ${marketChurn.totalClosedInRadius} gerai sejenis di radius ini berstatus Tutup Permanen (${marketChurn.closedRing1Count} di Ring 1, proporsi tutup ${marketChurn.churnRatePct}%).`
    );
  }
  if (chainCompetitorCount > 0) {
    tactics.push({
      title: 'Hindari Head-to-Head Harga dengan Jaringan Nasional',
      priority: 'Tinggi',
      action: `Jangan meniru katalog standar franchise yang ada di sekitar. Fokus pada produk artisan/lokal, personalisasi layanan, atau paket komunitas/kantor yang tidak dilayani ritel jaringan.`,
      impact: 'Menjaga margin kotor tetap sehat tanpa tersedot perang promo.',
    });
  }

  if (hasRatingData && vulnerableCompetitorCount >= 2) {
    tactics.push({
      title: 'Strategi Arbitrase Kualitas (Serap Pelanggan Tidak Puas)',
      priority: 'Tinggi',
      action: `Audit ulasan bintang 1–3 dari ${vulnerableCompetitorCount} pesaing rentan di Google Maps (keluhan antrean, rasa, parkir, atau keramahan), lalu jadikan solusi keluhan tersebut sebagai standar utama toko Anda.`,
      impact: 'Konversi cepat dari permintaan yang sudah ada tanpa biaya edukasi pasar dari nol.',
    });
  }

  if (analyzedCompetitors.length >= 3 && lateClosers / analyzedCompetitors.length < 0.25) {
    tactics.push({
      title: 'Kuasai Celah Jam Operasional (Pagi Awal / Malam Hari)',
      priority: 'Sedang',
      action: `Hanya ${lateClosers} pesaing yang buka hingga larut malam. Uji jam operasional lebih awal (sarapan/komuter) atau lebih malam untuk menangkap segmen yang belum terlayani.`,
      impact: 'Meningkatkan utilisasi biaya sewa bulanan dengan persaingan minimal di jam non-puncak.',
    });
  }

  tactics.push({
    title: 'Kunci Visibilitas Lokal & Retensi Radius 500 Meter',
    priority: 'Sedang',
    action: `Lengkapi Google Business Profile dengan foto profesional dan kejar 50 ulasan organik pertama (target ≥4,7★) dari radius ${rings[0].maxMeters}m melalui program loyalitas/member.`,
    impact: 'Meningkatkan bobot daya tarik pada Model Gravitasi lokal sehingga menangkap pencarian "terdekat" di Google Maps.',
  });

  return {
    decisionBadge,
    executiveSummary,
    cannibalizationDiagnosis,
    swot: { strengths, weaknesses, opportunities, threats },
    antiCannibalizationTactics: tactics.slice(0, 4),
    idealMinDistanceFromTopCompetitor: Math.max(
      cat.minSafeDistanceMeters,
      topCompetitor?.isChainBrand ? Math.round(cat.minSafeDistanceMeters * 1.45) : cat.minSafeDistanceMeters
    ),
  };
}
