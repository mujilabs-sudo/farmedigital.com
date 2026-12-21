import type {
  AnalyzedReviewItem,
  AspectSummary,
  GoogleMapsReview,
  ReviewAspectId,
  ReviewIntelligenceReport,
  ReviewSentiment,
} from './types.ts';

interface AspectLexicon {
  id: ReviewAspectId;
  label: string;
  /** Keywords that indicate this aspect is being discussed positively (flipped if negated) */
  positiveCues: string[];
  /** Keywords that directly indicate a complaint about this aspect */
  complaintCues: string[];
  /** Neutral aspect mentions (counted as complaint when inside a 1-3★ review or after a caveat) */
  neutralNouns: string[];
  /** Actionable Indonesian UMKM counter-strategy when competitors fail on this aspect */
  counterTactic: string;
}

const NEGATION_WORDS = new Set([
  'tidak',
  'tak',
  'ga',
  'gak',
  'gk',
  'ngga',
  'nggak',
  'enggak',
  'kurang',
  'belum',
  'bukan',
  'susah',
  'sulit',
  'minim',
  'jarang',
  'tanpa',
  'not',
  'no',
  'never',
  'less',
  'poor',
  'bad',
]);

const CAVEAT_MARKERS = [
  'tapi',
  'tetapi',
  'namun',
  'sayang',
  'sayangnya',
  'cuma',
  'cuman',
  'hanya saja',
  'minus',
  'minusnya',
  'kekurangannya',
  'kekurangan',
  'padahal',
  'sayang banget',
  'but ',
  'however',
  'unfortunately',
];

export const ASPECT_LEXICONS: AspectLexicon[] = [
  {
    id: 'parkir_akses',
    label: 'Parkir & Akses Lokasi',
    positiveCues: [
      'parkir luas',
      'parkiran luas',
      'parkir gampang',
      'parkir mudah',
      'parkir gratis',
      'parkir aman',
      'akses mudah',
      'strategis',
      'easy parking',
      'spacious parking',
    ],
    complaintCues: [
      'susah parkir',
      'parkir susah',
      'parkir sulit',
      'sulit parkir',
      'parkiran sempit',
      'parkir sempit',
      'parkir terbatas',
      'gak ada parkir',
      'tidak ada parkir',
      'parkir mahal',
      'tukang parkir',
      'jukir',
      'macet',
      'gang sempit',
      'susah cari parkir',
      'limited parking',
      'hard to park',
      'no parking',
    ],
    neutralNouns: ['parkir', 'parkiran', 'lahan parkir', 'akses jalan'],
    counterTactic:
      'Pastikan lokasi Anda punya kantong parkir jelas/bebas pungli, pasang rambu parkir terang, dan dorong opsi pre-order pickup / drive-thru singkat.',
  },
  {
    id: 'antrean_kecepatan',
    label: 'Antrean & Kecepatan Layanan',
    positiveCues: [
      'pelayanan cepat',
      'cepat banget',
      'cepet',
      'kilat',
      'satset',
      'sat set',
      'gak lama',
      'tidak lama',
      'tanpa antri',
      'fast service',
      'quick service',
    ],
    complaintCues: [
      'lama banget',
      'nunggu lama',
      'menunggu lama',
      'antri lama',
      'antre lama',
      'antrian panjang',
      'antrean panjang',
      'lambat',
      'lelet',
      'pelayanan lama',
      'kelamaan',
      'waiting list lama',
      'slow service',
      'long wait',
      'too slow',
    ],
    neutralNouns: ['antri', 'antre', 'antrian', 'antrean', 'waiting list', 'nunggu'],
    counterTactic:
      'Terapkan SOP penyajian cepat (<5 menit), sistem nomor antrean digital/WhatsApp booking, dan alur kasir terpisah antara dine-in dan ojol.',
  },
  {
    id: 'pelayanan_staf',
    label: 'Keramahan & Pelayanan Staf',
    positiveCues: [
      'ramah',
      'sopan',
      'helpful',
      'friendly',
      'baik banget',
      'pelayanan bagus',
      'pelayanan baik',
      'pelayanan memuaskan',
      'pelayanan mantap',
      'pelayanan juara',
      'komunikatif',
      'gercep',
      'attendant',
      'great service',
    ],
    complaintCues: [
      'jutek',
      'judes',
      'ketus',
      'sombong',
      'cuek',
      'kasar',
      'tidak ramah',
      'gak ramah',
      'ga ramah',
      'kurang ramah',
      'nggak ramah',
      'pelayanan buruk',
      'pelayanan jelek',
      'pelayanan kurang',
      'karyawan judes',
      'kasir jutek',
      'barista sombong',
      'rude',
      'unfriendly',
      'bad service',
      'poor service',
    ],
    neutralNouns: ['pelayanan', 'kasir', 'staf', 'staff', 'karyawan', 'barista', 'kapster', 'waiter', 'pelayan'],
    counterTactic:
      'Latih standar sapaan 3S (Senyum, Sapa, Salam) dan respons komplain cepat — di banyak titik UMKM Indonesia, keramahan staf menjadi alasan utama pelanggan pindah toko.',
  },
  {
    id: 'kualitas_produk',
    label: 'Kualitas Produk / Rasa / Hasil',
    positiveCues: [
      'enak',
      'mantap',
      'lezat',
      'juara',
      'nikmat',
      'seger',
      'segar',
      'fresh',
      'rapi',
      'rapih',
      'wangi',
      'konsisten',
      'nagih',
      'rekomended',
      'recommended',
      'berkualitas',
      'delicious',
      'tasty',
      'great coffee',
      'good food',
      'clean cut',
    ],
    complaintCues: [
      'masih rusak', 'rusak lagi', 'tidak beres', 'bocor lagi', 'mesin mati lagi',
      'obat kedaluwarsa', 'jahitan lepas', 'rambut tidak rata', 'baju hilang',
      'bau apek', 'basi', 'alat rusak', 'roti keras', 'gigi masih sakit',
      'tidak enak',
      'gak enak',
      'ga enak',
      'nggak enak',
      'kurang enak',
      'hambar',
      'keasinan',
      'kemanisan',
      'terlalu manis',
      'encer',
      'gosong',
      'basi',
      'bau apek',
      'kurang rapi',
      'tidak rapi',
      'berantakan',
      'asal asalan',
      'asal-asalan',
      'kecewa',
      'zonk',
      'menurun kualitas',
      'kualitas turun',
      'tidak konsisten',
      'beda rasa',
      'tasteless',
      'bland',
      'stale',
      'disappointed',
      'watery',
    ],
    neutralNouns: ['rasa', 'menu', 'kopi', 'makanan', 'potongan', 'hasil cucian', 'kualitas'],
    counterTactic:
      'Standarisasi resep/SOP dengan takaran baku (timbangan/timer) agar kualitas selalu konsisten, dan tawarkan garansi perbaikan/tukar produk untuk membangun kepercayaan awal.',
  },
  {
    id: 'harga_value',
    label: 'Harga & Porsi (Value for Money)',
    positiveCues: [
      'murah',
      'terjangkau',
      'worth it',
      'sesuai harga',
      'ramah kantong',
      'ramah di kantong',
      'porsi banyak',
      'porsi besar',
      'affordable',
      'reasonable price',
      'good value',
    ],
    complaintCues: [
      'mahal',
      'kemahalan',
      'agak mahal',
      'terlalu mahal',
      'overprice',
      'overpriced',
      'pricey',
      'gak worth',
      'tidak worth',
      'porsi kecil',
      'porsi sedikit',
      'porsi dikit',
      'mahal banget',
      'expensive',
      'too expensive',
      'small portion',
    ],
    neutralNouns: ['harga', 'porsi', 'biaya', 'tarif'],
    counterTactic:
      'Buat paket bundling hemat/entry-level yang transparan harganya untuk menarik pelanggan sensitif harga tanpa harus merusak margin produk unggulan.',
  },
  {
    id: 'kebersihan_nyaman',
    label: 'Kebersihan, AC & Kenyamanan Tempat',
    positiveCues: [
      'bersih',
      'nyaman',
      'cozy',
      'adem',
      'sejuk',
      'ac dingin',
      'estetik',
      'aesthetic',
      'homey',
      'luas',
      'instagramable',
      'wifi kencang',
      'banyak colokan',
      'clean',
      'comfortable',
      'nice ambiance',
    ],
    complaintCues: [
      'kotor',
      'jorok',
      'kurang bersih',
      'tidak bersih',
      'tempat panas',
      'ruangan panas',
      'agak panas',
      'panas banget',
      'gerah',
      'pengap',
      'ac mati',
      'ac panas',
      'ac kurang dingin',
      'bau tidak sedap',
      'bau rokok',
      'asap rokok',
      'nyamuk',
      'lalat',
      'kecoa',
      'toilet kotor',
      'tempat sempit',
      'ruangan sempit',
      'berisik',
      'bising',
      'wifi lemot',
      'kursi sedikit',
      'dirty',
      'too hot',
      'stuffy',
      'noisy',
      'smelly',
    ],
    neutralNouns: ['kebersihan', 'toilet', 'suasana', 'tempat', 'ruangan', 'wifi', 'colokan'],
    counterTactic:
      'Jadikan kebersihan toilet/meja, sirkulasi AC yang sejuk, pemisahan ruang smoking/non-smoking, serta Wi-Fi & colokan sebagai pembeda nyata yang langsung terasa saat masuk.',
  },
  {
    id: 'stok_jam_buka',
    label: 'Ketersediaan Stok & Jam Buka',
    positiveCues: [
      'lengkap',
      'stok lengkap',
      'buka pagi',
      'buka 24 jam',
      'buka sampai malam',
      'variasi banyak',
      'banyak pilihan',
    ],
    complaintCues: [
      'sering habis',
      'kosong terus',
      'sold out',
      'stok kosong',
      'menu habis',
      'tutup padahal',
      'buka telat',
      'sering tutup',
      'kurang lengkap',
      'tidak lengkap',
      'pilihan sedikit',
      'out of stock',
      'always closed',
    ],
    neutralNouns: ['stok', 'jam buka', 'ketersediaan'],
    counterTactic:
      'Jaga ketersediaan menu/layanan terlaris di jam puncak dan pastikan jadwal jam operasional di Google Maps selalu akurat (termasuk hari libur).',
  },
  {
    id: 'online_delivery',
    label: 'Pesanan Online & Pengemasan',
    positiveCues: [
      'packaging rapi',
      'kemasan rapi',
      'packing aman',
      'bungkus rapi',
      'cepat sampai',
    ],
    complaintCues: [
      'tumpah',
      'bocor',
      'salah kirim',
      'salah order',
      'salah pesanan',
      'kurang item',
      'kurang satu',
      'packaging jelek',
      'kemasan jelek',
      'tidak sesuai pesanan',
      'gofood lama',
      'grabfood lama',
      'wrong order',
      'missing item',
      'spilled',
    ],
    neutralNouns: ['gofood', 'grabfood', 'shopeefood', 'ojol', 'delivery', 'packaging', 'kemasan'],
    counterTactic:
      'Gunakan kemasan anti-tumpah/segel rapi dan checklist 2 tahap sebelum serah terima ke driver ojol agar rating aplikasi delivery melampaui pesaing.',
  },
];

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function hasPhraseWithNegationCheck(
  normalized: string,
  phrase: string
): { found: boolean; negated: boolean } {
  let start = 0;
  while (start < normalized.length) {
    const idx = normalized.indexOf(phrase, start);
    if (idx === -1) return { found: false, negated: false };

    const end = idx + phrase.length;
    const beforeOk = idx === 0 || !/[\p{L}\p{N}]/u.test(normalized[idx - 1]);
    const afterOk = end === normalized.length || !/[\p{L}\p{N}]/u.test(normalized[end]);

    if (beforeOk && afterOk) {
      const before = normalized.slice(Math.max(0, idx - 26), idx).trim();
      const prevWords = before ? before.split(/\s+/).slice(-3) : [];
      const negated = prevWords.some((w) => NEGATION_WORDS.has(w));
      return { found: true, negated };
    }
    start = idx + 1;
  }
  return { found: false, negated: false };
}

function splitAtCaveat(normalized: string): { before: string; after: string | null } {
  let earliest = -1;
  for (const marker of CAVEAT_MARKERS) {
    const pos = normalized.indexOf(marker);
    if (pos > 6 && (earliest === -1 || pos < earliest)) {
      earliest = pos;
    }
  }
  if (earliest === -1) return { before: normalized, after: null };
  return {
    before: normalized.slice(0, earliest),
    after: normalized.slice(earliest),
  };
}

export function analyzeSingleReview(
  review: GoogleMapsReview,
  competitorName?: string
): AnalyzedReviewItem {
  const normalized = normalizeText(review.text || '');
  const { after: caveatSegment } = splitAtCaveat(normalized);

  const positiveSet = new Set<ReviewAspectId>();
  const complaintSet = new Set<ReviewAspectId>();
  const matchedComplaintKeywords: string[] = [];

  for (const aspect of ASPECT_LEXICONS) {
    let aspectComplained = false;
    let aspectPraised = false;

    // 1. Check direct complaint cues with strict word-boundary matching
    for (const cue of aspect.complaintCues) {
      const check = hasPhraseWithNegationCheck(normalized, cue);
      if (check.found) {
        // Avoid double-negation like "gak mahal" or "tidak mengecewakan"
        if (
          check.negated &&
          (cue === 'mahal' || cue === 'lama banget' || cue === 'berisik' || cue === 'bising' || cue === 'expensive')
        ) {
          aspectPraised = true;
        } else {
          aspectComplained = true;
          matchedComplaintKeywords.push(cue);
        }
      }
    }

    // 2. Check positive cues (flip to complaint if preceded by Indonesian negation!)
    for (const cue of aspect.positiveCues) {
      const check = hasPhraseWithNegationCheck(normalized, cue);
      if (check.found) {
        if (check.negated) {
          aspectComplained = true;
          matchedComplaintKeywords.push(`kurang/tidak ${cue}`);
        } else {
          aspectPraised = true;
        }
      }
    }

    // 3. Check neutral aspect nouns inside low-star reviews (1-3★) or explicit negative caveat
    if (!aspectComplained && !aspectPraised) {
      for (const noun of aspect.neutralNouns) {
        const nounMatch = hasPhraseWithNegationCheck(normalized, noun).found;
        const inLowRating = review.rating !== null && review.rating <= 3 && nounMatch;
        const inCaveat = Boolean(
          caveatSegment &&
            hasPhraseWithNegationCheck(caveatSegment, noun).found &&
            (review.rating === null || review.rating <= 4)
        );
        if (inLowRating || inCaveat) {
          aspectComplained = true;
          matchedComplaintKeywords.push(noun);
          break;
        }
      }
    }

    if (aspectComplained) complaintSet.add(aspect.id);
    if (aspectPraised && !aspectComplained) positiveSet.add(aspect.id);
  }

  // Overall sentiment classification combining star rating + lexicon signals
  let sentiment: ReviewSentiment = 'positif';
  if (review.rating !== null && review.rating <= 2) {
    sentiment = 'keluhan';
  } else if (review.rating === 3) {
    sentiment = complaintSet.size > 0 || positiveSet.size === 0 ? 'keluhan' : 'campuran';
  } else if (complaintSet.size > 0 && positiveSet.size > 0) {
    sentiment = 'campuran';
  } else if (complaintSet.size > 0 && positiveSet.size === 0) {
    sentiment = review.rating !== null && review.rating >= 4 ? 'campuran' : 'keluhan';
  } else if (positiveSet.size > 0 || (review.rating !== null && review.rating >= 4)) {
    sentiment = 'positif';
  } else {
    sentiment = 'campuran';
  }

  return {
    ...review,
    sentiment,
    positiveAspects: [...positiveSet],
    complaintAspects: [...complaintSet],
    matchedComplaintKeywords: [...new Set(matchedComplaintKeywords)].slice(0, 5),
    competitorName,
  };
}

export function analyzeReviewsCollection(
  items: Array<{ review: GoogleMapsReview; competitorName?: string }>
): ReviewIntelligenceReport {
  const analyzedItems = items.map(({ review, competitorName }) =>
    analyzeSingleReview(review, competitorName)
  );

  const total = analyzedItems.length;
  const positiveCount = analyzedItems.filter((r) => r.sentiment === 'positif').length;
  const mixedCount = analyzedItems.filter((r) => r.sentiment === 'campuran').length;
  const complaintCount = analyzedItems.filter((r) => r.sentiment === 'keluhan').length;

  const statsMap = new Map<
    ReviewAspectId,
    { complaintCount: number; positiveCount: number; sampleQuote?: string }
  >();

  for (const lex of ASPECT_LEXICONS) {
    statsMap.set(lex.id, { complaintCount: 0, positiveCount: 0 });
  }

  for (const item of analyzedItems) {
    for (const asp of item.complaintAspects) {
      const entry = statsMap.get(asp)!;
      entry.complaintCount++;
      if (!entry.sampleQuote && item.text.length > 0) {
        entry.sampleQuote =
          item.text.length > 150 ? `${item.text.slice(0, 147).trim()}...` : item.text;
      }
    }
    for (const asp of item.positiveAspects) {
      const entry = statsMap.get(asp)!;
      entry.positiveCount++;
    }
  }

  const summaries: AspectSummary[] = ASPECT_LEXICONS.map((lex) => {
    const s = statsMap.get(lex.id)!;
    return {
      aspectId: lex.id,
      label: lex.label,
      complaintCount: s.complaintCount,
      positiveCount: s.positiveCount,
      complaintSharePct: total > 0 ? Math.round((s.complaintCount / total) * 100) : 0,
      sampleQuote: s.sampleQuote,
      counterTactic: lex.counterTactic,
    };
  });

  const topComplaints = summaries
    .filter((s) => s.complaintCount > 0)
    .sort((a, b) => b.complaintCount - a.complaintCount);

  const topStrengths = summaries
    .filter((s) => s.positiveCount > 0)
    .sort((a, b) => b.positiveCount - a.positiveCount);

  let executiveTakeaway = '';
  if (total === 0) {
    executiveTakeaway = 'Belum ada teks ulasan pelanggan yang dapat dibedah pada profil ini.';
  } else if (topComplaints.length > 0) {
    const top1 = topComplaints[0];
    const top2 = topComplaints[1];
    executiveTakeaway = `Dari ${total} ulasan Google Maps yang dibedah (tanpa AI), celah keluhan terbesar pelanggan pesaing ada pada ${top1.label} (${top1.complaintCount} ulasan / ${top1.complaintSharePct}%)${
      top2 ? ` dan ${top2.label} (${top2.complaintCount} ulasan)` : ''
    }. Memperbaiki aspek ini sejak hari pertama menjadi jalur tercepat merebut pelanggan eksisting.`;
  } else if (topStrengths.length > 0) {
    const best = topStrengths[0];
    executiveTakeaway = `Dari ${total} sampel ulasan, pesaing dinilai sangat kuat pada ${best.label} (${best.positiveCount} sebutan positif) dengan keluhan tertulis minimal. Untuk menang, Anda perlu diferensiasi konsep/menu, bukan sekadar meniru standar yang sudah ada.`;
  } else {
    executiveTakeaway = `${total} ulasan telah diproses: mayoritas berupa pujian singkat atau rating bintang tanpa rincian keluhan spesifik.`;
  }

  return {
    totalReviewsAnalyzed: total,
    positiveCount,
    mixedCount,
    complaintCount,
    topComplaints,
    topStrengths,
    analyzedItems,
    executiveTakeaway,
  };
}
