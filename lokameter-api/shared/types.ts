export type PriceTier = 'ekonomis' | 'menengah' | 'premium';

export type DataSourceMode = 'auto' | 'google_maps_scrape' | 'google_places_api' | 'serpapi' | 'osm_overpass';

export type AnchorType =
  | 'university'
  | 'school'
  | 'office'
  | 'transit'
  | 'hospital'
  | 'clinic'
  | 'mall'
  | 'market'
  | 'residential'
  | 'hotel'
  | 'mosque';

export interface BusinessCategoryConfig {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  primarySearchQuery: string;
  secondaryQueries: string[];
  osmFilters: Array<{ key: string; value: string }>;
  defaultRadiusMeters: number;
  /** Jangkauan efektif mikro (meter) agar skor tidak terdistorsi saat user memindai radius lebar 5-25 km */
  microCatchmentRadiusMeters: number;
  /** True untuk bisnis pembelian impulsif / jarak jalan kaki yang sangat sensitif micro-location & cuaca */
  isImpulseMicroBusiness?: boolean;
  /** Threshold jumlah pesaing efektif per km² sebelum pasar mulai jenuh */
  saturationThresholdPerKm2: number;
  /** Jarak minimum sehat (meter) dari pesaing langsung sejenis */
  minSafeDistanceMeters: number;
  /** Eksponen peluruhan jarak (lambda) pada Model Gravitasi Huff */
  huffDistanceDecay: number;
  /** Target jumlah ulasan rata-rata pasar yang tervalidasi */
  validatedDemandReviewTarget: number;
  idealAnchors: AnchorType[];
  /** Penjelasan singkat kenapa tipe anchor di atas ideal sebagai generator trafik kategori ini */
  idealAnchorRationale: string;
  nationalChains: string[];
  typicalTicketIdr: string;
  deliverySensitivity: 'Rendah' | 'Sedang' | 'Tinggi';
}

export interface AssessmentRequest {
  businessCategoryId: string;
  customKeyword?: string;
  includeSimilarProducts?: boolean;
  locationQuery: string;
  lat?: number;
  lng?: number;
  radiusMeters: number;
  targetPriceTier: PriceTier;
  monthlyRentBudgetIdr?: number;
  dataSourceMode?: DataSourceMode;
  googlePlacesApiKey?: string;
  serpApiKey?: string;
  maxResults?: number;
}

export interface GoogleMapsReview {
  id: string;
  author: string;
  rating: number | null;
  relativeTime: string;
  text: string;
}

export type ReviewAspectId =
  | 'parkir_akses'
  | 'antrean_kecepatan'
  | 'pelayanan_staf'
  | 'kualitas_produk'
  | 'harga_value'
  | 'kebersihan_nyaman'
  | 'stok_jam_buka'
  | 'online_delivery';

export type ReviewSentiment = 'positif' | 'campuran' | 'keluhan';

export interface AnalyzedReviewItem extends GoogleMapsReview {
  sentiment: ReviewSentiment;
  positiveAspects: ReviewAspectId[];
  complaintAspects: ReviewAspectId[];
  matchedComplaintKeywords: string[];
  competitorName?: string;
}

export interface AspectSummary {
  aspectId: ReviewAspectId;
  label: string;
  complaintCount: number;
  positiveCount: number;
  complaintSharePct: number;
  sampleQuote?: string;
  counterTactic: string;
}

export interface ReviewIntelligenceReport {
  totalReviewsAnalyzed: number;
  positiveCount: number;
  mixedCount: number;
  complaintCount: number;
  topComplaints: AspectSummary[];
  topStrengths: AspectSummary[];
  analyzedItems: AnalyzedReviewItem[];
  executiveTakeaway: string;
}

export interface AreaReviewAuditResponse {
  competitorsAudited: Array<{
    id: string;
    name: string;
    rating: number | null;
    reviewCount: number;
    distanceMeters: number;
    fetchedReviewCount: number;
    note?: string;
  }>;
  report: ReviewIntelligenceReport;
}

export interface FinancialSimulationInputs {
  dailyOrders?: number;
  capacity?: number;
  avgOrderValueIdr: number;
  cogsPct: number;
  monthlyRentIdr: number;
  monthlyPayrollIdr: number;
  monthlyUtilitiesMarketingIdr: number;
  initialCapexIdr: number;
  operatingDaysPerMonth: number;
}

export interface FinancialScenario {
  id: 'konservatif' | 'realistis' | 'optimis';
  label: string;
  subtitle: string;
  estimatedDailyOrders: number;
  monthlyRevenueIdr: number;
  monthlyGrossProfitIdr: number;
  monthlyNetProfitIdr: number;
  netMarginPct: number;
  paybackMonths: number | null; // null if negative profit
  rentToRevenuePct: number;
}

export interface FinancialSimulationResult {
  contributionMarginPerOrderIdr: number;
  contributionMarginPct: number;
  totalMonthlyFixedCostIdr: number;
  bepMonthlyOrders: number;
  bepDailyOrders: number;
  bepMonthlyRevenueIdr: number;
  maxSafeMonthlyRentIdr: number;
  locationDemandIndex: number; // 0.55 - 1.35 multiplier
  cannibalizationDragPct: number;
  financialVerdict: 'LAYAK FINANSIAL' | 'MARGIN TIPIS — NEGO SEWA' | 'BERISIKO — BEBAN TETAP TERLALU TINGGI';
  rentHealthStatus: 'Sangat Sehat' | 'Sehat' | 'Berat' | 'Bahaya';
  isConservativeCalibrated?: boolean;
  calibrationNote?: string;
  scenarios: FinancialScenario[];
  advisoryNotes: string[];
}

export interface CompetitorContactInfo {
  phone: string | null;
  whatsappUrl: string | null;
  email: string | null;
  website: string | null;
  instagramUrl: string | null;
  contactEnriched: boolean;
  contactNote?: string;
}

export interface RawCompetitor {
  manualMapsLink?: boolean;
  id: string;
  name: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  rating: number | null;
  reviewCount: number;
  reviewSnippet?: string | null;
  reviews?: GoogleMapsReview[];
  priceLevel: 1 | 2 | 3 | 4 | null;
  isOpenNow?: boolean | null;
  isPermanentlyClosed?: boolean;
  openingHoursText?: string | null;
  closesLate?: boolean;
  is24Hours?: boolean;
  phone?: string | null;
  whatsappUrl?: string | null;
  email?: string | null;
  website?: string | null;
  instagramUrl?: string | null;
  contactEnriched?: boolean;
  similarityHint?: {
    similarityType: SimilarityType;
    similarityWeight: number;
    similarityScorePct: number;
    similarityLabel: string;
  };
  googleMapsUrl: string;
  source: 'manual_maps' | 'google_maps_scrape' | 'google_places_api' | 'serpapi' | 'osm_overpass';
}

export type ThreatLevel = 'tinggi' | 'sedang' | 'rendah';
export type RingZone = 'inti' | 'primer' | 'sekunder';
export type SimilarityType = 'langsung' | 'serupa';

export interface AnalyzedCompetitor extends RawCompetitor {
  distanceMeters: number;
  bearingDegrees: number;
  compassDirection: string;
  ringZone: RingZone;
  ringWeight: number;
  isChainBrand: boolean;
  matchedChain?: string;
  attractivenessScore: number;
  huffCaptureSharePct: number | null;
  threatLevel: ThreatLevel;
  threatReasons: string[];
  isVulnerable: boolean;
  similarityType: SimilarityType;
  similarityScorePct: number;
  similarityLabel: string;
}

export interface ClosedCompetitor {
  id: string;
  name: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  compassDirection: string;
  ringZone: RingZone;
  rating: number | null;
  reviewCount: number;
  isChainBrand: boolean;
  matchedChain?: string;
  googleMapsUrl: string;
}

export interface MarketChurnReport {
  totalClosedInRadius: number;
  closedRing1Count: number;
  closedChainCount: number;
  /** Rasio gerai tutup dibanding total (aktif + tutup) dalam persen 0-100 */
  churnRatePct: number;
  riskLevel: 'aman' | 'waspada' | 'tinggi';
  /** Koreksi skor kelayakan (0-16 poin) agar bekas gerai tutup tidak terbaca sebagai Blue Ocean semu */
  feasibilityPenaltyPoints: number;
  headline: string;
  transparencyNote: string;
  closedCompetitors: ClosedCompetitor[];
}

export interface AnchorPOI {
  id: string;
  name: string;
  type: AnchorType;
  typeLabel: string;
  lat: number;
  lng: number;
  distanceMeters: number;
  isIdealForBusiness: boolean;
}

export interface ParameterBreakdown {
  id: string;
  name: string;
  shortName: string;
  weightPct: number;
  score: number; // 0-100 (higher = better for opening business)
  weightedContribution: number;
  status: 'unggul' | 'baik' | 'waspada' | 'kritis';
  headlineMetric: string;
  explanation: string;
  formulaSummary: string;
  details: Array<{ label: string; value: string }>;
}

export interface RingSummary {
  zone: RingZone;
  label: string;
  minMeters: number;
  maxMeters: number;
  weightMultiplier: number;
  count: number;
  chainCount: number;
  avgRating: number | null;
  totalReviews: number;
}

export interface SweetSpotCandidate {
  direction: string;
  bearingDegrees: number;
  shiftMeters: number;
  lat: number;
  lng: number;
  estimatedCannibalizationIndex: number;
  cannibalizationDelta: number; // negative = improvement
  nearbyRing1Count: number;
  recommendationNote: string;
}

export interface StrategicPlaybook {
  decisionBadge: 'DATA BELUM CUKUP' | 'LAYAK EKSEKUSI' | 'LAYAK DENGAN DIFERENSIASI' | 'WASPADA KETAT' | 'GESER LOKASI' | 'HINDARI ZONA MERAH';
  executiveSummary: string;
  cannibalizationDiagnosis: string;
  swot: {
    strengths: string[];
    weaknesses: string[];
    opportunities: string[];
    threats: string[];
  };
  antiCannibalizationTactics: Array<{
    title: string;
    priority: 'Tinggi' | 'Sedang';
    action: string;
    impact: string;
  }>;
  idealMinDistanceFromTopCompetitor: number;
}

export type ScanStatus = 'success' | 'partial' | 'failed';
export interface DataQuality {
  status: 'ready' | 'empty' | 'limited' | 'partial' | 'failed';
  reason: string;
}
export interface SectorQuality extends DataQuality {
  categoryId: string;
  label: string;
}
export type ReviewChoice = 'langsung' | 'serupa' | 'exclude';
export interface ScanPass {
  query: string;
  lat: number;
  lng: number;
  status: 'ok' | 'failed' | 'skipped';
  cards: number;
}
export interface ScanReport {
  passes: ScanPass[];
  duplicates: number;
  missingCoordinates: number;
}
export interface ReviewCandidate {
  raw: RawCompetitor;
  distance: number;
  automatic: ReviewChoice;
  reason: string;
  choice?: ReviewChoice;
}
export interface SectorCheck {
  id: string;
  label: string;
  before: number;
  after: number | null;
  status: ScanStatus;
  report?: ScanReport;
}
export interface DataProvenance {
  report?: ScanReport;
  manualChanges?: number;
  scanStatus?: ScanStatus;
  requestedMode?: DataSourceMode;
  primarySource: 'google_maps_scrape' | 'google_places_api' | 'serpapi' | 'osm_overpass';
  primarySourceLabel: string;
  anchorSourceLabel: string;
  searchQueryUsed: string;
  scrapedAtIso: string;
  durationMs: number;
  totalRawFound: number;
  totalWithinRadius: number;
  rawWithinRadius?: number;
  originalKeyword?: string;
  includeSimilarProducts?: boolean;
  notes: string[];
  usedFallback: boolean;
}

export interface AssessmentResult {
  modelVersion?: string;
  financialInputs?: FinancialSimulationInputs;
  samples?: { at: string; active: string[]; seen: string[] }[];
  referenceNames?: string;
  quality: DataQuality;
  review?: { candidates: ReviewCandidate[]; anchorUnavailable: boolean; originalNotes: string[] };
  id: string;
  businessNameLabel: string;
  businessCategoryId: string;
  searchKeyword: string;
  location: {
    query: string;
    displayName: string;
    lat: number;
    lng: number;
    radiusMeters: number;
    areaKm2: number;
  };
  targetPriceTier: PriceTier;
  monthlyRentBudgetIdr?: number;

  /** Skor Kelayakan Lokasi (SKL) 0-100: makin tinggi makin layak buka usaha */
  feasibilityScore: number | null;
  feasibilityGrade: null | 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D' | 'E';

  /** Indeks Kanibalisasi Pasar (MCI) 0-100 poin: makin tinggi makin besar risiko rebutan pelanggan */
  cannibalizationIndex: number | null;
  cannibalizationLevel: null | 'Rendah (Blue Ocean)' | 'Terkendali' | 'Sedang–Tinggi' | 'Tinggi (Red Ocean)' | 'Kritis (Jenuh Ekstrem)';

  /** Estimasi pangsa pasar awal masuk berdasarkan Model Gravitasi Huff */
  estimatedNewEntrantSharePct: number | null;
  /** HHI (0 - 10.000) konsentrasi kekuatan kompetitor */
  hhiConcentration: number | null;
  /** Jumlah pesaing berbobot berdasarkan ring jarak */
  effectiveCompetitorCount: number;
  /** Rasio saturasi terhadap ambang batas kategori (1.0 = tepat di batas jenuh) */
  saturationRatio: number | null;
  /** Jarak ke pesaing terdekat (meter) */
  nearestCompetitorMeters: number | null;
  /** Jumlah kompetitor kategori rentan (rating < 4.2 atau ulasan < 30) */
  vulnerableCompetitorCount: number;
  /** Rata-rata rating semua pesaing di radius */
  averageCompetitorRating: number | null;
  /** Total ulasan seluruh pesaing (indikasi volume permintaan) */
  totalMarketReviews: number;
  /** Jumlah brand nasional / jaringan franchise di radius */
  chainCompetitorCount: number;

  parameters: ParameterBreakdown[];
  rings: RingSummary[];
  competitors: AnalyzedCompetitor[];
  marketChurn: MarketChurnReport;
  anchors: AnchorPOI[];
  sweetSpots: SweetSpotCandidate[];
  playbook: StrategicPlaybook;
  provenance: DataProvenance;
}

export interface GeocodeSuggestion {
  displayName: string;
  shortName: string;
  lat: number;
  lng: number;
  type: string;
  source?: 'google_maps' | 'arcgis' | 'osm' | 'direct';
}

export interface StreamProgressEvent {
  step: number;
  totalSteps: number;
  stage: string;
  message: string;
  detail?: string;
}

export type OpportunityArchetype =
  | 'Blue Ocean Murni'
  | 'Celah Pasar Terbuka'
  | 'Peluang Arbitrase Kualitas'
  | 'Bekas Gerai Tutup (Waspada)'
  | 'Pasar Selektif (Butuh Niche)'
  | 'Red Ocean (Hindari)';

export type OpportunityStatus = 'unverified' | 'sangat_ideal' | 'potensial' | 'selektif' | 'hindari';

export interface LocationDnaProfile {
  archetypeTitle: string;
  archetypeSummary: string;
  dominantDrivers: string[];
  commercialVibrancy: 'Tinggi' | 'Menengah' | 'Berkembang';
  totalCrossSectorBusinesses: number;
  totalAnchorsFound: number;
  anchorBreakdown: Array<{ type: AnchorType; label: string; count: number }>;
}

export interface BusinessOpportunityItem {
  rank: number;
  categoryId: string;
  categoryLabel: string;
  shortLabel: string;
  description: string;
  typicalTicketIdr: string;
  deliverySensitivity: 'Rendah' | 'Sedang' | 'Tinggi';

  /** Skor Potensi Usaha Ideal 0-100 (makin tinggi makin ideal dibuka di lokasi ini) */
  opportunityScore: number;
  opportunityGrade: 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D' | 'E';
  status: OpportunityStatus;
  archetype: OpportunityArchetype;

  /** 4 Pilar Sub-Skor (0-100) */
  pillars: {
    whiteSpaceScore: number; // 32% - belum banyak pesaing sejenis
    anchorFitScore: number; // 28% - kecocokan generator trafik sekitar
    entryEaseScore: number; // 22% - minim franchise & celah rating pesaing
    financialRoiScore: number; // 18% - potensi margin & kecepatan BEP
  };

  /** Metrik Suplai & Persaingan Riil */
  competitorCount: number;
  directCompetitorCount: number;
  similarCompetitorCount: number;
  ring1Count: number;
  ring2Count: number;
  ring3Count: number;
  saturationRatio: number;
  cannibalizationIndex: number;
  nearestCompetitorMeters: number | null;
  nearestCompetitorName: string | null;
  strongestCompetitorName: string | null;
  averageRating: number | null;
  totalReviews: number;
  chainCount: number;
  vulnerableCount: number;
  closedCount: number;
  closedRing1Count: number;
  closedChainCount: number;
  churnRatePct: number;
  closedExamples: Array<{ name: string; distanceMeters: number; isChainBrand: boolean }>;
  survivorshipNote: string;
  wideRadiusWarning?: string;
  idealAnchorsMatched: AnchorPOI[];

  /** Proyeksi Finansial Ringkas di Titik Ini */
  recommendedPriceTier: PriceTier;
  financialPreview: {
    estimatedDailyOrders: number;
    bepDailyOrders: number;
    monthlyRevenueIdr: number;
    monthlyNetProfitIdr: number;
    netMarginPct: number;
    paybackMonths: number | null;
    maxSafeMonthlyRentIdr: number;
  };

  /** Deep Analysis Dossier (100% Deterministik Tanpa AI) */
  deepAnalysis: {
    whyIdealHeadline: string;
    supplyGapAnalysis: string;
    anchorSynergyAnalysis: string;
    competitorWeaknessAnalysis: string;
    recommendedConcept: string;
    first90DaysPlan: string[];
    keyRisks: string[];
  };
}

export interface OpportunityDiscoveryRequest {
  verifyTop?: boolean;
  allowPaidChecks?: boolean;
  locationQuery: string;
  lat?: number;
  lng?: number;
  radiusMeters: number;
  monthlyRentBudgetIdr?: number;
  dataSourceMode?: DataSourceMode;
  googlePlacesApiKey?: string;
  serpApiKey?: string;
}

export interface OpportunityDiscoveryResult {
  id: string;
  location: {
    query: string;
    displayName: string;
    lat: number;
    lng: number;
    radiusMeters: number;
    areaKm2: number;
  };
  monthlyRentBudgetIdr?: number;
  locationDna: LocationDnaProfile;
  opportunities: BusinessOpportunityItem[]; // Sorted rank #1 (most ideal) -> #12 (most saturated)
  topRecommended: BusinessOpportunityItem[]; // Top 3
  avoidCategories: BusinessOpportunityItem[]; // Bottom 3 most saturated
  anchors: AnchorPOI[];
  provenance: {
    primarySourceLabel: string;
    anchorSourceLabel: string;
    checks?: SectorCheck[];
    sectorQuality: SectorQuality[];
    sectorsScanned: number;
    totalBusinessesScanned: number;
    durationMs: number;
    scrapedAtIso: string;
    notes: string[];
  };
}
