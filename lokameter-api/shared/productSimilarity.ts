import type { BusinessCategoryConfig, RawCompetitor, SimilarityType } from './types.ts';

export function parseSearchKeyword(value = '') {
  const [query, ...parts] = value.trim().replace(/\s+/g, ' ')
    .split(/\s+(?:bukan|tanpa|kecuali|selain)\s+|\s+-\s*/i);
  const excluded = parts.flatMap(part => part.split(/,|\s+(?:dan|atau)\s+/i))
    .map(term => term.trim()).filter(Boolean);
  return { query: query.replace(/[,;]$/, '').trim(), excluded };
}

function matchesExclusion(text: string, term: string) {
  if (/^(?:cuci steam|steam|cuci kendaraan)$/i.test(term)) {
    return /\b(?:cuci|pencucian|steam|(?:car|motorbike|motorcycle|bike)\s*wash)\b/i.test(text);
  }
  const words = text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
  const tokens = term.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return tokens.length > 0 && tokens.every(token => words.includes(token));
}

export interface ProductSimilarityMatch {
  similarityType: SimilarityType;
  /** 1.0 = exact direct competitor, 0.55 - 0.85 = close product substitute */
  similarityWeight: number;
  similarityScorePct: number;
  similarityLabel: string;
  /** True when the listing is clearly a B2B raw-material supplier rather than a retail competitor */
  isNonRetailSupplier: boolean;
  /** True when the listing is clearly unrelated to the target business/keyword (e.g. Bakery for Pecel Lele) */
  isIrrelevant?: boolean;
}

interface CustomKeywordCluster {
  pattern: RegExp;
  label: string;
  extraQueries: string[];
  directKeywords: RegExp;
  similarKeywords: RegExp;
  similarLabel: string;
}

const CUSTOM_KEYWORD_CLUSTERS: CustomKeywordCluster[] = [
  {
    pattern: /\b(pecel\s*lele|lele|lamongan)\b/i,
    label: 'Pecel Lele / Lamongan',
    extraQueries: ['ayam penyet lamongan'],
    directKeywords: /\b(pecel\s*lele|lele|lamongan)\b/i,
    similarKeywords: /\b(penyet|penyetan|ayam\s*goreng|bebek\s*goreng|sambal|sambel|sari\s*laut|warteg)\b/i,
    similarLabel: 'Serupa: Ayam Penyet / Bebek / Lamongan',
  },
  {
    pattern: /\b(bakso|baso|mie\s*ayam|mi\s*ayam)\b/i,
    label: 'Bakso & Mie Ayam',
    extraQueries: ['mie ayam bakso'],
    directKeywords: /\b(bakso|baso|mie\s*ayam|mi\s*ayam)\b/i,
    similarKeywords: /\b(soto|sate|pangsit|bakmi|cwiemie|mie\s*yamin|mie\s*gacoan|ramen)\b/i,
    similarLabel: 'Serupa: Bakmi / Soto / Mie Kuah',
  },
  {
    pattern: /\b(ayam\s*geprek|geprek|fried\s*chicken|ayam\s*crispy)\b/i,
    label: 'Ayam Geprek & Crispy',
    extraQueries: ['ayam goreng crispy'],
    directKeywords: /\b(geprek|fried\s*chicken|crispy|kfc|richeese|hisana|sabana|dkriuk|rocket\s*chicken)\b/i,
    similarKeywords: /\b(ayam\s*goreng|penyet|bakar|nasi\s*kulit|rice\s*bowl)\b/i,
    similarLabel: 'Serupa: Ayam Goreng / Penyet / Fast Food',
  },
  {
    pattern: /\b(seblak|baso\s*aci|boci|cilok|cimol)\b/i,
    label: 'Seblak & Jajanan Pedas',
    extraQueries: ['baso aci seblak'],
    directKeywords: /\b(seblak|baso\s*aci|boci)\b/i,
    similarKeywords: /\b(cilok|cimol|cuanki|pentol|mie\s*pedas|mie\s*gacoan|jajanan)\b/i,
    similarLabel: 'Serupa: Baso Aci / Cuanki / Jajanan Pedas',
  },
  {
    pattern: /\b(martabak|terang\s*bulan|pukis)\b/i,
    label: 'Martabak & Terang Bulan',
    extraQueries: ['terang bulan martabak'],
    directKeywords: /\b(martabak|terang\s*bulan)\b/i,
    similarKeywords: /\b(pukis|pancong|kue\s*cubit|roti\s*bakar|pisang\s*keju|donat)\b/i,
    similarLabel: 'Serupa: Roti Bakar / Pancong / Camilan Malam',
  },
  {
    pattern: /\b(es\s*krim|ice\s*cream|mixue|gelato|boba|es\s*teh|thai\s*tea)\b/i,
    label: 'Minuman Dingin & Es Krim',
    extraQueries: ['es krim', 'es teh boba'],
    directKeywords: /\b(es\s*krim|ice\s*cream|gelato|mixue|momoyo|bingxue|wedrink|ai-?cha|boba|es\s*teh|thai\s*tea|haus!|chatime|xiboba|teh\s*poci|teh\s*solo|jus|juice|minuman)\b/i,
    similarKeywords: /\b(kopi|coffee|cafe|kafe|matcha|cokelat|chocolate|milkshake|smoothie|dessert|pudding)\b/i,
    similarLabel: 'Serupa: Minuman Dingin / Kopi Susu / Dessert',
  },
  {
    pattern: /\b(kopi|coffee|cafe|kafe|warkop)\b/i,
    label: 'Kopi & Kafe',
    extraQueries: ['kedai kopi'],
    directKeywords: /\b(kopi|coffee|cafe|kafe|roastery|espresso|barista|starbucks|kenangan|fore|tuku|janji\s*jiwa|tomoro|nako)\b/i,
    similarKeywords: /\b(warkop|boba|tea|teh|bakery|pastry|matcha|point\s*coffee|familymart|lawson)\b/i,
    similarLabel: 'Serupa: Warkop / Beverage Bar / Bakery Cafe',
  },
  {
    pattern: /\b(padang|warteg|soto|nasi\s*uduk|nasi\s*goreng)\b/i,
    label: 'Kuliner Nasi Harian',
    extraQueries: ['warung makan rumah makan'],
    directKeywords: /\b(padang|minang|warteg|tegal|soto|nasi\s*uduk|nasi\s*goreng|rumah\s*makan|warung\s*makan)\b/i,
    similarKeywords: /\b(katering|catering|rice\s*bowl|ayam|bebek|pecel|bakso|mie|restoran|kuliner)\b/i,
    similarLabel: 'Serupa: Warung Makan / Kuliner Harian',
  },
];

/**
 * Category-level multi-query expansion so composite categories NEVER undercount
 * popular Indonesian brands/variants (e.g. Mixue/Bingxue/Es Teh for minuman_boba,
 * Indomaret/Alfamart for toko_sembako, Pangkas Rambut for barbershop, Cuci Motor for bengkel_cuci).
 */
const CATEGORY_EXPANSION_QUERIES: Record<string, string[]> = {
  coffee_shop: ['coffee shop', 'kedai kopi'],
  warung_makan: ['rumah makan', 'warung makan'],
  minuman_boba: ['es teh boba minuman', 'es krim', 'es teh'],
  barbershop: ['barbershop', 'pangkas rambut'],
  laundry: ['laundry kiloan', 'coin laundry'],
  apotek: ['apotek', 'apotik'],
  klinik_gigi: ['klinik gigi', 'dokter gigi'],
  toko_sembako: ['toko sembako', 'minimarket indomaret alfamart'],
  bengkel_cuci: ['bengkel motor', 'cuci motor mobil'],
  bakery_kue: ['toko roti bakery', 'toko kue'],
  pet_shop: ['pet shop', 'grooming hewan'],
  gym_fitness: ['gym fitness', 'studio pilates yoga'],
};

/**
 * Category-level regex patterns to classify direct vs product-similarity matches
 * and filter out obvious B2B raw-material wholesale suppliers (e.g. "Toko Grosir Bubuk Minuman").
 */
const CATEGORY_MATCH_RULES: Record<
  string,
  {
    directPattern: RegExp;
    similarPattern: RegExp;
    similarLabel: string;
    nonRetailPattern?: RegExp;
  }
> = {
  coffee_shop: {
    directPattern: /\b(kopi|coffee|cafe|kafe|roastery|espresso|latte|kenangan|fore|starbucks|tuku|janji\s*jiwa|tomoro|nako|kulo|excelso|point\s*coffee)\b/i,
    similarPattern: /\b(warkop|teh|tea|boba|bakery|pastry|matcha|bistro|billiard|lounge|familymart|lawson|minuman)\b/i,
    similarLabel: 'Serupa: Minuman / Warkop / Bakery Cafe',
    nonRetailPattern: /\b(grosir\s*biji|supplier\s*kopi|mesin\s*kopi|distributor\s*kopi|bubuk\s*kopi\s*kiloan)\b/i,
  },
  warung_makan: {
    directPattern: /\b(rumah\s*makan|warung\s*makan|restoran|restaurant|warteg|padang|bakso|mie|soto|sate|ayam|bebek|pecel|nasi|kuliner|geprek|penyet|seafood|kedai\s*makan|kantin|food\s*court)\b/i,
    similarPattern: /\b(cafe|kafe|catering|katering|bakery|martabak|seblak|dimsum|sushi|pizza|burger|fast\s*food)\b/i,
    similarLabel: 'Serupa: Kuliner Cepat Saji / Kafe Makan',
  },
  minuman_boba: {
    directPattern: /\b(es\s*krim|ice\s*cream|gelato|mixue|momoyo|bingxue|wedrink|ai-?cha|cooltime|boba|bubble|es\s*teh|teh\s*poci|teh\s*solo|thai\s*tea|haus!|chatime|xiboba|koi\s*the|kokumi|jus|juice|es\s*campur|es\s*buah|es\s*teler|es\s*mambo|es\s*kelapa|minuman|tea\s*bar|tea\s*house|tianlala|best\s*tea|sinar\s*garut)\b/i,
    similarPattern: /\b(kopi|coffee|cafe|kafe|matcha|cokelat|milkshake|smoothie|dessert|yogurt|indomaret|alfamart|alfamidi|familymart|lawson|minimarket)\b/i,
    similarLabel: 'Serupa: Kopi Susu / Dessert / Minuman Dingin',
    nonRetailPattern: /\b(bubuk\s*minuman|powder\s*drink|grosir\s*thai\s*tea|supplier\s*boba|agen\s*es\s*kristal|pabrik\s*es|toko\s*bahan\s*minuman|kemasan\s*cup)\b/i,
  },
  barbershop: {
    directPattern: /\b(barber|barbershop|pangkas\s*rambut|potong\s*rambut|cukur|haircut|captain|ixobox|barberbox|chief|paxi)\b/i,
    similarPattern: /\b(salon|hair\s*studio|kecantikan|beauty|grooming|spa|men'?s\s*care)\b/i,
    similarLabel: 'Serupa: Salon Rambut / Grooming',
    nonRetailPattern: /\b(jual\s*alat\s*cukur|supplier\s*barber|kursi\s*barber)\b/i,
  },
  laundry: {
    directPattern: /\b(laundry|londri|binatu|cuci\s*kiloan|coin\s*laundry|dry\s*clean|5asec|simply\s*fresh|speed\s*queen|qlaundry)\b/i,
    similarPattern: /\b(cuci\s*sepatu|cuci\s*karpet|cuci\s*sofa|setrika|cleaning)\b/i,
    similarLabel: 'Serupa: Cuci Sepatu / Karpet / Jasa Kebersihan',
    nonRetailPattern: /\b(parfum\s*laundry|deterjen\s*laundry|mesin\s*laundry|supplier\s*laundry|kimia\s*laundry)\b/i,
  },
  apotek: {
    directPattern: /\b(apotek|apotik|pharmacy|kimia\s*farma|k-?24|century|guardian|watsons|roxy|viva\s*apotek|farmaku|alpro)\b/i,
    similarPattern: /\b(toko\s*obat|herbal|klinik|clinic|puskesmas|alkes|kesehatan)\b/i,
    similarLabel: 'Serupa: Toko Obat / Klinik / Kesehatan',
  },
  klinik_gigi: {
    directPattern: /\b(gigi|dental|dentist|orthodont|fdc|audy|satudental|damessa|orange\s*dental)\b/i,
    similarPattern: /\b(klinik\s*kecantikan|estetika|aesthetic|skincare|natasha|erha|zap|benings|klinik\s*pratama)\b/i,
    similarLabel: 'Serupa: Klinik Estetika / Klinik Pratama',
  },
  toko_sembako: {
    directPattern: /\b(sembako|kelontong|minimarket|grocery store|indomaret|alfamart|alfamidi|superindo|swalayan|supermarket|mart\b|grosir|warung\s*madura|warung\s*sembako|circle\s*k|familymart|lawson|naga|hari\s*hari|tip\s*top)\b/i,
    similarPattern: /\b(agen\s*beras|agen\s*telur|toko\s*plastik|pasar|koperasi|frozen\s*food|toko\s*harian)\b/i,
    similarLabel: 'Serupa: Agen Sembako / Frozen Food / Toko Harian',
  },
  bengkel_cuci: {
    directPattern: /\b(bengkel|motorcycle repair|motorbike repair|servis|service\s*motor|service\s*mobil|ahass|planet\s*ban|shop\s*&?\s*drive|mobeng|oli|ban|tambal\s*ban|cuci\s*motor|cuci\s*mobil|car\s*wash|steam\s*motor|detailing|auto)\b/i,
    similarPattern: /\b(variasi|aksesoris\s*motor|sparepart|suku\s*cadang|salon\s*mobil|poles|spooring)\b/i,
    similarLabel: 'Serupa: Sparepart / Salon & Variasi Kendaraan',
  },
  bakery_kue: {
    directPattern: /\b(bakery|roti|kue|cake|pastry|holland|breadtalk|mako|tous\s*les\s*jours|harvest|amanda|brownies|donat|donut|j\.?co|clairmont|patisserie|croissant)\b/i,
    similarPattern: /\b(martabak|bolu|jajanan\s*pasar|snack\s*box|kue\s*basah|dessert|cafe|kafe)\b/i,
    similarLabel: 'Serupa: Kue Basah / Dessert / Cafe Pastry',
    nonRetailPattern: /\b(toko\s*bahan\s*kue|tbk\b|supplier\s*tepung|loyang)\b/i,
  },
  pet_shop: {
    directPattern: /\b(pet\s*shop|petshop|pet store|toko hewan|toko perlengkapan hewan|grooming|pakan\s*kucing|pakan\s*hewan|pet\s*hotel|pet\s*care|pet\s*kingdom|groovy|rajapetshop)\b/i,
    similarPattern: /\b(dokter\s*hewan|klinik\s*hewan|vet\b|poultry|toko\s*burung|pakan\s*ternak)\b/i,
    similarLabel: 'Serupa: Klinik Hewan / Toko Pakan',
  },
  gym_fitness: {
    directPattern: /\b(gym|fitness|pilates|yoga|crossfit|fit\s*hub|fithub|anytime|celebrity\s*fitness|gold'?s\s*gym|kebugaran|bodybuilding)\b/i,
    similarPattern: /\b(sanggar\s*senam|zumba|aerobic|boxing|muay\s*thai|bela\s*diri|padel|sport\s*center|studio\s*olahraga)\b/i,
    similarLabel: 'Serupa: Studio Senam / Bela Diri / Sport Center',
  },
};

/**
 * Build smart multi-query list for Google Maps scraping so similar products
 * (brands, synonyms, Indonesian variants) are actively discovered instead of missed.
 */
export function buildSimilaritySearchQueries(
  category: BusinessCategoryConfig,
  customKeyword?: string,
  mode: 'deep' | 'census' = 'deep',
  includeSimilarProducts = true
): string[] {
  const { query: custom } = parseSearchKeyword(customKeyword);

  // Case 1: User typed a custom keyword (e.g. "Pecel Lele", "Seblak", "Es Krim")
  if (custom) {
    if (!includeSimilarProducts) {
      return [custom];
    }
    const queries = [custom];
    for (const cluster of CUSTOM_KEYWORD_CLUSTERS) {
      if (cluster.pattern.test(custom)) {
        for (const extra of cluster.extraQueries) {
          if (extra.toLowerCase() !== custom.toLowerCase() && !queries.includes(extra)) {
            queries.push(extra);
          }
        }
        break;
      }
    }
    return queries.slice(0, mode === 'deep' ? 2 : 1);
  }

  // Case 2: Preset business category
  const preset = CATEGORY_EXPANSION_QUERIES[category.id];
  if (preset && preset.length > 0) {
    if (!includeSimilarProducts) {
      return [preset[0]];
    }
    if (mode === 'census') {
      // Keep 12-sector census fast: run multi-query expansion only for composite categories that fragment heavily on Google Maps
      if (category.id === 'minuman_boba') return ['es teh boba minuman', 'es krim', 'es teh'];
      if (category.id === 'barbershop') return ['barbershop', 'pangkas rambut'];
      if (category.id === 'toko_sembako') return ['toko sembako', 'minimarket'];
      if (category.id === 'bengkel_cuci') return ['bengkel motor', 'cuci motor mobil'];
      return [preset[0]];
    }
    // Deep single-location assessment: run up to 2–3 expanded queries for maximum product coverage
    return preset.slice(0, category.id === 'minuman_boba' ? 3 : 2);
  }

  return [category.primarySearchQuery];
}

// Equivalent terms only. Related products belong to the substitute rules above.
const ALIASES = [
  ['coffee shop', 'kedai kopi', 'kedai coffee', 'cafe', 'kafe'],
  ['rumah makan', 'warung makan', 'restoran', 'restaurant'],
  ['es teh', 'iced tea', 'ice tea'], ['boba', 'bubble tea'], ['es krim', 'ice cream'],
  ['barbershop', 'barber shop', 'pangkas rambut', 'potong rambut', 'tukang cukur'],
  ['laundry', 'binatu', 'londri', 'laundromat'],
  ['apotek', 'apotik', 'pharmacy'],
  ['klinik gigi', 'dokter gigi', 'dental clinic', 'dentist'],
  ['toko sembako', 'toko kelontong', 'grocery store', 'warung sembako'],
  ['bengkel motor', 'bengkel sepeda motor', 'servis motor', 'service motor', 'motorcycle repair shop', 'motorbike repair shop', 'motorcycle repair'],
  ['toko roti', 'bakery', 'bread shop'], ['toko kue', 'cake shop'],
  ['pet shop', 'petshop', 'pet store', 'toko hewan', 'toko perlengkapan hewan peliharaan'],
  ['gym', 'fitness', 'pusat kebugaran', 'fitness center'],
  ['bakso', 'baso'], ['mi ayam', 'mie ayam'], ['kopi', 'coffee'],
];

export function normalizeListing(text: string): string {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function equivalentQuery(text: string) {
  const query = normalizeListing(text);
  return ALIASES.find(group => group.includes(query))?.find(alias => alias !== query);
}

function hasPhrase(text: string, phrase: string) {
  return Boolean(phrase) && (' ' + text + ' ').includes(' ' + phrase + ' ');
}

export function classifyProductSimilarity(
  raw: Pick<RawCompetitor, 'name' | 'category' | 'address' | 'reviewSnippet'> & { source?: RawCompetitor['source'] },
  category: BusinessCategoryConfig,
  customKeyword?: string
): ProductSimilarityMatch {
  const { query, excluded } = parseSearchKeyword(customKeyword);
  const target = normalizeListing(query);
  const name = normalizeListing(raw.name);
  // Legacy results used a composite preset as a placeholder for missing Maps categories.
  const type = raw.category === category.shortLabel && raw.category.includes('&') ? '' : normalizeListing(raw.category);
  const identity = name + ' ' + type;
  const rule = CATEGORY_MATCH_RULES[category.id];
  const match = (weight: number, label: string, supplier = false): ProductSimilarityMatch => ({
    similarityType: weight === 1 ? 'langsung' : 'serupa',
    similarityWeight: weight, similarityScorePct: Math.round(weight * 100),
    similarityLabel: label, isNonRetailSupplier: supplier, isIrrelevant: weight === 0,
  });
  const exclusion = excluded.find(term => matchesExclusion(name, term) || matchesExclusion(type, term));
  if (exclusion) return match(0, 'Dikecualikan · ' + exclusion);
  if (rule?.nonRetailPattern?.test(identity)) return match(0, 'Pemasok bahan atau peralatan', true);

  if (target) {
    const aliases = ALIASES.find(group => group.includes(target)) ?? [target];
    if (aliases.includes('barbershop') && rule?.directPattern.test(identity) && category.id === 'barbershop')
      return match(1, 'Identitas pangkas rambut atau barber');
    const repair = aliases.includes('bengkel motor');
    if (repair) {
      const cars = /\b(mobil|auto|car)\b/.test(type) && !/\b(motor|motorbike|motorcycle)\b/.test(type);
      if (cars || matchesExclusion(type, 'cuci steam')) return match(0, 'Layanan mobil atau pencucian');
      if (/\bahass\b/.test(identity) || (/\bmotor\b/.test(identity) && /\b(bengkel|servis|service|reparasi)\b/.test(identity)))
        return match(1, 'Bengkel atau servis sepeda motor');
    }
    const hit = aliases.find(term => hasPhrase(name, term) || hasPhrase(type, term));
    if (hit) return match(1, (hasPhrase(name, hit) ? 'Nama' : 'Kategori') + ' memuat “' + hit + '”');
    const cluster = CUSTOM_KEYWORD_CLUSTERS.find(c => c.pattern.test(target));
    if (cluster?.directKeywords.test(identity) || cluster?.similarKeywords.test(identity))
      return match(0.7, 'Produk terkait · ' + cluster.label);
    if (rule?.similarPattern.test(identity) && (rule.directPattern.test(target) || repair))
      return match(0.65, rule.similarLabel);
    if (aliases.some(term => hasPhrase(normalizeListing(raw.reviewSnippet ?? ''), term)))
      return match(0, 'Perlu verifikasi · hanya muncul di ulasan');
    return match(0, 'Perlu verifikasi · nama dan kategori belum cocok');
  }

  // ArcGIS uses broad Beauty Salon labels, also transported as osm_overpass by older Workers.
  if (category.id === 'barbershop' && !rule.directPattern.test(identity) && rule.similarPattern.test(identity))
    return match(0.7, rule.similarLabel);
  const osmCategory = raw.source === 'osm_overpass' && category.osmFilters.some(filter =>
    filter.value !== '*' && hasPhrase(type, normalizeListing(filter.value)));
  const presetAlias = ALIASES.some(group => group.includes(category.primarySearchQuery) &&
    group.some(term => hasPhrase(name, term) || hasPhrase(type, term)));
  if (rule?.directPattern.test(identity) || presetAlias || osmCategory) return match(1, 'Cocok dengan kategori ' + category.shortLabel);
  if (rule?.similarPattern.test(identity)) return match(0.7, rule.similarLabel);
  return match(0, 'Perlu verifikasi · kategori tidak dikenali');
}

/**
 * Cross-sector product-similarity rules for 12-Sector Opportunity Discovery ("Cari Usaha Ideal").
 * Pulls in substitute businesses already scraped in sibling sectors (never skipping similar products!)
 * with calibrated partial cannibalization weights.
 */
interface CrossSectorSubstituteRule {
  sourceSectorId: string;
  matchPattern: RegExp;
  label: string;
  weight: number;
  maxToPull: number;
}

const CROSS_SECTOR_SUBSTITUTE_RULES: Record<string, CrossSectorSubstituteRule[]> = {
  minuman_boba: [
    {
      sourceSectorId: 'coffee_shop',
      matchPattern: /\b(kopi|coffee|kenangan|fore|janji\s*jiwa|tomoro|tuku|kulo|point\s*coffee|tea|teh|matcha|boba|drink|cafe|kafe)\b/i,
      label: 'Substitusi Minuman Dingin & Kopi Susu',
      weight: 0.65,
      maxToPull: 8,
    },
    {
      sourceSectorId: 'toko_sembako',
      matchPattern: /\b(indomaret|alfamart|alfamidi|familymart|lawson|circle\s*k)\b/i,
      label: 'Substitusi Es Krim & Minuman Dingin Minimarket',
      weight: 0.45,
      maxToPull: 6,
    },
  ],
  coffee_shop: [
    {
      sourceSectorId: 'minuman_boba',
      matchPattern: /\b(haus!|mixue|chatime|tea|teh|boba|matcha|kopi|coffee)\b/i,
      label: 'Substitusi Gerai Minuman Grab-and-Go',
      weight: 0.55,
      maxToPull: 6,
    },
    {
      sourceSectorId: 'bakery_kue',
      matchPattern: /\b(cafe|kafe|coffee|kopi|j\.?co|starbucks|harvest|pastry)\b/i,
      label: 'Substitusi Bakery & Coffee Cafe',
      weight: 0.65,
      maxToPull: 5,
    },
  ],
  bakery_kue: [
    {
      sourceSectorId: 'coffee_shop',
      matchPattern: /\b(bakery|pastry|cake|roti|croissant|donut|donat|j\.?co)\b/i,
      label: 'Substitusi Kafe Pastry & Roti',
      weight: 0.65,
      maxToPull: 5,
    },
  ],
  warung_makan: [
    {
      sourceSectorId: 'coffee_shop',
      matchPattern: /\b(resto|restoran|bistro|eatery|kitchen|dapur|makan|warkop)\b/i,
      label: 'Substitusi Kafe / Eatery Makan',
      weight: 0.55,
      maxToPull: 5,
    },
  ],
  apotek: [
    {
      sourceSectorId: 'toko_sembako',
      matchPattern: /\b(guardian|watsons|century|apotek|kimia\s*farma)\b/i,
      label: 'Substitusi Ritel Kesehatan & OTC',
      weight: 0.65,
      maxToPull: 4,
    },
  ],
};

/**
 * Enrich a target sector's raw competitor pool with similar-product substitutes
 * already discovered in sibling sectors during the 12-sector census (deduplicated!).
 */
export function mergeCrossSectorSubstitutes(
  targetCategoryId: string,
  ownRaw: RawCompetitor[],
  byCategoryId: Record<string, RawCompetitor[]>
): RawCompetitor[] {
  const rules = CROSS_SECTOR_SUBSTITUTE_RULES[targetCategoryId];
  if (!rules || rules.length === 0) return ownRaw;

  const merged: RawCompetitor[] = [...ownRaw];
  const seen = new Set(
    ownRaw.map((r) => `${r.name.toLowerCase()}|${r.lat.toFixed(4)}|${r.lng.toFixed(4)}`)
  );

  for (const rule of rules) {
    const siblingPool = byCategoryId[rule.sourceSectorId] ?? [];
    let pulled = 0;
    for (const item of siblingPool) {
      if (item.isPermanentlyClosed) continue;
      const hay = `${item.name} ${item.category}`.toLowerCase();
      if (!rule.matchPattern.test(hay)) continue;

      const key = `${item.name.toLowerCase()}|${item.lat.toFixed(4)}|${item.lng.toFixed(4)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      merged.push({
        ...item,
        id: `sub-${targetCategoryId}-${item.id}`,
        similarityHint: {
          similarityType: 'serupa',
          similarityWeight: rule.weight,
          similarityScorePct: Math.round(rule.weight * 100),
          similarityLabel: rule.label,
        },
      });
      pulled++;
      if (pulled >= rule.maxToPull) break;
    }
  }

  return merged;
}
