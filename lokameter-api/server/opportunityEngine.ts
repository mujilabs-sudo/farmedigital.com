import { classifyProductSimilarity } from '../shared/productSimilarity.ts';
import { distinctPlaces } from './scanPlan.ts';
import type { ScrapeResult } from './googleMapsScraper.ts';
import type { SectorCheck } from '../shared/types.ts';
import { assessEvidence, canScore } from '../shared/assessment.ts';
import { haversineMeters } from './geo.ts';
import type { SectorQuality, ScanStatus, DataProvenance } from '../shared/types.ts';
import crypto from 'node:crypto';
import { selectSectorAnchors } from './anchorCollector.ts';
import { ANCHOR_LABELS, BUSINESS_CATEGORIES } from '../shared/categories.ts';
import { getDefaultFinancialInputs, runFinancialSimulation } from '../shared/financialSimulator.ts';
import { mergeCrossSectorSubstitutes } from '../shared/productSimilarity.ts';
import type {
  AnchorPOI,
  AnchorType,
  BusinessCategoryConfig,
  BusinessOpportunityItem,
  LocationDnaProfile,
  OpportunityArchetype,
  OpportunityDiscoveryResult,
  OpportunityStatus,
  PriceTier,
  RawCompetitor,
} from '../shared/types.ts';
import { runLocationAssessment } from './scoringEngine.ts';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function fmtDist(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
}

interface SectorConceptGuide {
  defaultConcept: string;
  campusAngle: string;
  officeAngle: string;
  residentialAngle: string;
  medicalAngle: string;
  first90Days: [string, string, string];
  keyRisks: [string, string];
}

const SECTOR_CONCEPT_GUIDES: Record<string, SectorConceptGuide> = {
  coffee_shop: {
    defaultConcept: 'Kedai Kopi Lokal & Grab-and-Go dengan menu kopi susu signature + pastry harian.',
    campusAngle: 'Coffee Space ramah mahasiswa (Wi-Fi kencang, banyak colokan, paket kopi + camilan Rp20–28rb, buka pagi hingga malam).',
    officeAngle: 'Express Coffee Bar + Paket Langganan Kopi Pagi/Meeting Box untuk pekerja kantoran sekitar.',
    residentialAngle: 'Neighborhood Coffee & Community Space yang nyaman untuk WFH, keluarga muda, dan pesan antar radius 2 km.',
    medicalAngle: 'Kopi & Minuman Hangat Grab-and-Go dengan layanan cepat bagi keluarga pasien & tenaga medis shift malam.',
    first90Days: [
      'Kunci 3 menu signature (kopi susu lokal, non-kopi matcha/cokelat, dan 1 camilan pendamping margin tinggi).',
      'Aktifkan Google Business Profile dengan foto ruang & menu jelas, lalu targetkan 50 ulasan organik ≥4,7★ dalam 45 hari.',
      'Bangun retensi radius 500m lewat kartu stamp digital (beli 5 gratis 1) dan paket bundling pagi/ojol.',
    ],
    keyRisks: [
      'Perang diskon aplikasi delivery (GoFood/GrabFood) yang menggerus margin jika terlalu bergantung pada promo.',
      'Ketidakstabilan rasa saat barista berganti bila tidak memakai takaran gramasi & resep baku.',
    ],
  },
  warung_makan: {
    defaultConcept: 'Rumah Makan Cepat Saji Modern (menu harian familiar + paket nasi lauk siap santap yang higienis).',
    campusAngle: 'Kuliner Porsi Kenyang Ramah Kantong (paket mahasiswa Rp16–25rb, refill es teh, penyajian <4 menit).',
    officeAngle: 'Rice Bowl & Lunch Catering Harian (pre-order makan siang grup kantor + layanan bungkus cepat).',
    residentialAngle: 'Warung Makan Keluarga & Lauk Matang Siap Bawa Pulang (fokus makan malam & pesanan akhir pekan).',
    medicalAngle: 'Rumah Makan Higienis & Menu Kuah Hangat (sop/soto/bubur) dengan jam buka awal pagi hingga larut malam.',
    first90Days: [
      'Batasi 6–8 menu inti agar perputaran bahan baku selalu segar dan pemborosan (food waste) < 5%.',
      'Pisahkan alur antrean makan di tempat dengan pengambilan ojol agar jam makan siang tidak macet.',
      'Tawarkan paket langganan makan siang/catering mingguan ke penghuni sekitar untuk mengunci omzet dasar.',
    ],
    keyRisks: [
      'Fluktuasi harga bahan pokok (cabai, ayam, beras, minyak) yang langsung menekan HPP.',
      'Komplain antrean panjang pada jam puncak (12.00–13.30) jika persiapan bahan tidak matang.',
    ],
  },
  minuman_boba: {
    defaultConcept: 'Gerai Minuman Segar Kekinian (teh artisan, jus segar, atau es krim soft-serve) dengan model booth efisien.',
    campusAngle: 'Gerai Minuman Cepat & Harga Pelajar (Rp10–20rb, paket beli 2 lebih hemat untuk jam pulang kuliah/sekolah).',
    officeAngle: 'Fresh Tea, Matcha & Cold-Pressed Juice sehat untuk jeda sore pekerja kantor.',
    residentialAngle: 'Gerai Es Krim & Minuman Keluarga dekat area jajan sore warga dan taman/minimarket.',
    medicalAngle: 'Minuman Segar & Jus Buah Asli Tanpa Pengawet untuk penjenguk dan tenaga kesehatan.',
    first90Days: [
      'Optimalkan tampilan etalase/booth yang terang dan menu visual besar agar menarik pembeli impulsif dari jalan.',
      'Gunakan cup sealer anti-tumpah agar rating pesanan ojol tetap tinggi dan ulasan buruk nol.',
      'Rotasi 1 menu musiman setiap bulan agar pelanggan lokal punya alasan terus kembali.',
    ],
    keyRisks: [
      'Siklus tren minuman cepat berganti — hindari terlalu bergantung pada satu topping viral sesaat.',
      'Penurunan volume saat musim hujan bila tidak dilengkapi varian minuman hangat atau camilan pendamping.',
    ],
  },
  barbershop: {
    defaultConcept: 'Modern Neighborhood Barbershop dengan standar kebersihan alat tinggi, ruang ber-AC, dan booking WhatsApp.',
    campusAngle: 'Barbershop Gaya Anak Muda & Paket Pelajar (haircut + wash + styling, harga transparan Rp30–45rb).',
    officeAngle: 'Executive Grooming Express (buka sore hingga jam 21.30 dengan booking slot agar pekerja tidak antre).',
    residentialAngle: 'Family & Men Barbershop (layanan potong rambut pria dewasa & anak-anak, ramai akhir pekan).',
    medicalAngle: 'Barbershop Higienis dengan sterilisasi alat UV terbuka dan layanan cepat tanpa tunggu lama.',
    first90Days: [
      'Rekrut 2–3 kapster berpengalaman dengan skema bagi hasil + bonus ulasan bintang 5 dari pelanggan.',
      'Pasang sistem booking jam via WhatsApp untuk memutus keluhan antrean panjang di akhir pekan.',
      'Tawarkan produk grooming tambahan (pomade, hair tonic, cuci pijat) untuk mendongkrak struk 25%.',
    ],
    keyRisks: [
      'Risiko kapster pindah membawa pelanggan tetap jika tidak diikat sistem kompensasi & CRM toko.',
      'Trafik sangat timpang antara hari kerja (sepi) dan akhir pekan (penuh) bila tidak ada promo weekday.',
    ],
  },
  laundry: {
    defaultConcept: 'Laundry Kiloan Modern + Express 6 Jam dengan sistem pencatatan nota digital & antar-jemput gratis radius 1,5 km.',
    campusAngle: 'Laundry Kiloan & Coin Self-Service Mahasiswa (paket bulanan kost, cuci lipat rapi, buka hingga jam 22.00).',
    officeAngle: 'Laundry Express & Setrika Uap Kemeja Kerja dengan jadwal pickup pagi / antar malam via WhatsApp.',
    residentialAngle: 'Laundry Keluarga + Cuci Bedcover/Karpet/Sepatu yang margin satuannya jauh lebih tinggi dari kiloan biasa.',
    medicalAngle: 'Laundry Higienis Terpisah (1 mesin 1 pelanggan, deterjen antiseptik) untuk keluarga pasien & staf medis.',
    first90Days: [
      'Terapkan kebijakan "1 Mesin 1 Pelanggan" dan label tagging tahan air agar nol kasus pakaian tertukar.',
      'Sebarkan stiker magnet / brosur WA pickup ke seluruh kos-kosan, apartemen, dan perumahan dalam radius 1 km.',
      'Tambahkan layanan margin tinggi (cuci sepatu, stroller, bedcover, dry clean jas) di luar kiloan reguler.',
    ],
    keyRisks: [
      'Lonjakan tagihan listrik/gas LPG dan air jika kapasitas mesin tidak sesuai rasio volume harian.',
      'Komplain pakaian luntur, hilang, atau bau apek yang cepat merusak reputasi lokal dari mulut ke mulut.',
    ],
  },
  apotek: {
    defaultConcept: 'Apotek Komunitas Modern dengan stok obat generik & paten lengkap, cek tensi/gula darah, dan konsultasi apoteker.',
    campusAngle: 'Apotek + Kebutuhan Kesehatan Harian Mahasiswa (vitamin, skincare dasar, obat ringan, buka sampai malam).',
    officeAngle: 'Apotek Kesehatan Pekerja (suplemen imun, obat flu/maag, alat P3K kantor, layanan kirim instan).',
    residentialAngle: 'Apotek Keluarga 16–24 Jam (obat anak, lansia, layanan tebus resep via WhatsApp & antar ke rumah).',
    medicalAngle: 'Apotek Pendamping Klinik/RS dengan ketersediaan obat resep spesialis yang lengkap dan antrean racik cepat.',
    first90Days: [
      'Lengkapi perizinan SIA/SIPA & kerjasama distributor resmi (PBF) agar harga beli kompetitif dan pasokan stabil.',
      'Bangun daftar stok fast-moving 200 SKU utama berdasarkan pola penyakit & demografi warga sekitar.',
      'Sediakan layanan kirim obat cepat lewat WhatsApp untuk mengunci pelanggan rutin lansia & ibu rumah tangga.',
    ],
    keyRisks: [
      'Modal kerja tertahan pada obat slow-moving atau mendekati tanggal kedaluwarsa (expired stock).',
      'Margin obat OTC ketat sehingga perlu diseimbangkan dengan produk suplemen, alkes, dan layanan cek kesehatan.',
    ],
  },
  klinik_gigi: {
    defaultConcept: 'Klinik Gigi Keluarga Modern yang transparan biaya (scaling, tambal, estetik, behel) dengan reservasi online.',
    campusAngle: 'Dental Care Anak Muda & Estetik (paket scaling hemat, bleaching, aligner/behel cicilan ringan).',
    officeAngle: 'Klinik Gigi Profesional dengan jam praktik sore–malam & Sabtu-Minggu, mendukung klaim asuransi/reimbursement.',
    residentialAngle: 'Family Dental Clinic ramah anak & keluarga dengan ruang tunggu nyaman dan pengingat kontrol 6 bulanan.',
    medicalAngle: 'Praktek Dokter Gigi Terpadu dengan standar sterilisasi tinggi dan rujukan antar-layanan medis sekitar.',
    first90Days: [
      'Publikasikan daftar harga transparan untuk perawatan dasar (scaling, tambal, cabut) guna menghilangkan rasa takut pasien.',
      'Jalankan promo konsultasi + scaling perdana untuk membangun basis 100 pasien pertama dan ulasan Google Maps 4,9★.',
      'Gunakan sistem pengingat kontrol rutin 6 bulan via WhatsApp agar menghasilkan pendapatan berulang.',
    ],
    keyRisks: [
      'Biaya investasi awal (dental unit, izin klinik, renovasi) tinggi sehingga salah memilih lokasi sangat mahal.',
      'Ketergantungan pada jadwal dokter gigi — siapkan minimal 2 shift dokter agar jam buka konsisten.',
    ],
  },
  toko_sembako: {
    defaultConcept: 'Warung Kelontong Modern / Agen Sembako Semi-Swalayan (beras, minyak, galon, gas LPG, telur) dengan harga grosir.',
    campusAngle: 'Minimarket Lokal & Kebutuhan Kost (air galon antar kamar, mie, kopi sachet, alat mandi, buka larut malam).',
    officeAngle: 'Toko Kebutuhan Harian & Pantry Kantor (air mineral dus, snack, kopi, tisu) dengan layanan kirim cepat.',
    residentialAngle: 'Agen Sembako & Bahan Dapur Warga (telur, beras, galon, gas 3kg/12kg, pembayaran QRIS & pesan WA).',
    medicalAngle: 'Toko Kebutuhan Dasar & Buah/Minuman Siap Beli dengan jam operasional panjang untuk penunggu pasien.',
    first90Days: [
      'Gunakan sistem kasir POS sederhana untuk memantau perputaran stok harian dan mencegah kebocoran kas.',
      'Jadikan beras, telur, air galon, dan gas LPG sebagai penarik trafik utama (traffic driver) lalu raih margin di produk pendamping.',
      'Tawarkan layanan antar gratis radius 500m lewat WhatsApp — keunggulan utama yang tidak dimiliki minimarket besar.',
    ],
    keyRisks: [
      'Margin kotor tipis (12–18%), sangat rentan terhadap selisih stok, pencurian, atau barang kedaluwarsa.',
      'Persaingan promo rutin jaringan minimarket nasional bila hanya menjual produk bermerek identik.',
    ],
  },
  bengkel_cuci: {
    defaultConcept: 'Bengkel Servis Berkala + Cuci Motor/Mobil Hidrolik dengan ruang tunggu ber-AC, kopi gratis, dan harga transparan.',
    campusAngle: 'Servis Ringan, Ganti Oli & Cuci Motor Cepat harga mahasiswa + buka sampai malam.',
    officeAngle: 'Cuci & Detailing Kendaraan Sistem Drop-Off / Pick-Up saat pemilik kendaraan sedang bekerja di kantor.',
    residentialAngle: 'Bengkel & Cuci Kendaraan Keluarga (servis rutin motor/mobil, tambal ban tubeless, cuci salju akhir pekan).',
    medicalAngle: 'Cuci & Servis Cepat di jalur akses utama dengan fasilitas ruang tunggu nyaman & Wi-Fi.',
    first90Days: [
      'Pasang papan daftar harga jasa & oli transparan agar pelanggan baru langsung percaya (menghapus stigma getok harga).',
      'Kirim pengingat servis berkala / ganti oli setiap 2 bulan via WhatsApp kepada setiap pelanggan tercatat.',
      'Jaga kebersihan area kerja dan kecepatan cuci (<20 menit untuk motor) agar antrean bergerak lancar.',
    ],
    keyRisks: [
      'Masalah pembuangan limbah oli/air cucian dan izin lingkungan jika drainase tidak disiapkan dengan baik.',
      'Ketergantungan pada keahlian mekanik senior serta ketersediaan suku cadang fast-moving.',
    ],
  },
  bakery_kue: {
    defaultConcept: 'Artisan Neighborhood Bakery (roti segar panggang setiap pagi, roti manis harian, dan cake ulang tahun siap bawa).',
    campusAngle: 'Roti Panggang Hangat & Pastry Ekonomis (Rp8–18rb) untuk sarapan cepat dan camilan belajar.',
    officeAngle: 'Bakery & Snack Box Meeting (pre-order kue kotak kantor/rapat + paket sarapan roti & kopi).',
    residentialAngle: 'Toko Roti Keluarga & Kue Ulang Tahun Custom dengan aroma panggangan segar langsung dari oven terbuka.',
    medicalAngle: 'Toko Roti Lembut & Hampers Buah/Kue Siap Bawa untuk tamu yang hendak menjenguk pasien.',
    first90Days: [
      'Atur jadwal pemanggangan dua kali sehari (pagi 07.00 dan sore 15.30) agar aroma roti segar menarik pejalan kaki.',
      'Buka kanal pre-order Snack Box untuk kantor, sekolah, arisan, dan pengajian sekitar guna mendongkrak volume B2B.',
      'Terapkan diskon roti sisa jam 20.00 (bundle hemat) agar sisa harian terjual habis tanpa merusak citra merek.',
    ],
    keyRisks: [
      'Produk roti segar memiliki umur simpan sangat pendek (1–2 hari) sehingga prediksi produksi harian sangat krusial.',
      'Kenaikan harga mentega, tepung, telur, dan cokelat yang perlu diantisipasi lewat penyesuaian porsi/paket.',
    ],
  },
  pet_shop: {
    defaultConcept: 'Pet Shop, Grooming Higienis & Pet Hotel Skala Komunitas dengan layanan antar pakan rutin via WhatsApp.',
    campusAngle: 'Pet Shop Pakan Kucing Repack Ekonomis + Grooming Terjangkau untuk mahasiswa pecinta hewan.',
    officeAngle: 'Pet Grooming & Daycare Penitipan Hewan (drop pagi sebelum kerja, jemput sore) dengan update foto via WA.',
    residentialAngle: 'One-Stop Pet Care Keluarga (pakan premium & ekonomis, pasir, grooming kutu/jamur, dan penitipan libur).',
    medicalAngle: 'Pet Shop & Klinik Hewan Kolaboratif yang fokus pada nutrisi pemulihan dan kebersihan hewan.',
    first90Days: [
      'Sediakan layanan antar pakan/pasir kucing berat gratis dalam radius 2 km — memicu repeat order bulanan otomatis.',
      'Kirim foto/video "before-after" setiap sesi grooming ke pemilik hewan untuk memicu promosi organik di media sosial.',
      'Bangun database jenis hewan & jadwal makan pelanggan untuk penawaran restock otomatis tiap 3–4 minggu.',
    ],
    keyRisks: [
      'Risiko bau atau keluhan suara hewan dari tetangga ruko jika ventilasi & peredam suara grooming tidak memadai.',
      'Modal stok berbagai merek pakan besar jika tidak memfokuskan 70% stok pada 15 merek terlaris.',
    ],
  },
  gym_fitness: {
    defaultConcept: 'Boutique Gym / Studio Pilates & Kelas Komunitas (membership fleksibel bulanan + paket Personal Trainer).',
    campusAngle: 'Gym Modern Harga Mahasiswa & Paket Teman (buka 06.00–22.00, alat beban lengkap, tanpa kontrak tahunan ribet).',
    officeAngle: 'After-Office Fitness & Pilates Studio (kelas jam 07.00 pagi & 18.00–20.30 sore, fasilitas shower bersih).',
    residentialAngle: 'Studio Pilates, Yoga & Kebugaran Warga (kelas khusus ibu/wanita pagi hari + gym umum sore hari).',
    medicalAngle: 'Studio Kebugaran & Latihan Postur/Rehabilitasi Ringan dengan pendampingan pelatih bersertifikat.',
    first90Days: [
      'Jalankan program Pre-Sale Founding Member (diskon 25% untuk 100 pendaftar pertama) guna menutup biaya operasional awal.',
      'Jaga kebersihan ruang ganti, kamar mandi, dan suhu AC — ini pembeda terbesar yang paling sering dikeluhkan di gym lokal.',
      'Bangun tantangan komunitas 30 hari agar tingkat perpanjangan membership (retention rate) di atas 75%.',
    ],
    keyRisks: [
      'Investasi alat & sewa ruang luas sangat besar, sehingga arus kas rapuh jika jumlah member aktif < 150 orang.',
      'Tingkat berhenti langganan (churn) tinggi setelah bulan ke-3 bila tidak ada program kelas atau komunitas aktif.',
    ],
  },
};

function buildLocationDna(
  anchors: AnchorPOI[],
  totalCrossSectorBusinesses: number
): LocationDnaProfile {
  const countsByType = new Map<AnchorType, number>();
  for (const a of anchors) {
    countsByType.set(a.type, (countsByType.get(a.type) ?? 0) + 1);
  }

  const eduCount = (countsByType.get('university') ?? 0) * 2 + (countsByType.get('school') ?? 0);
  const officeTransitCount = (countsByType.get('office') ?? 0) + (countsByType.get('transit') ?? 0) * 1.5;
  const residentialCount =
    (countsByType.get('residential') ?? 0) * 1.6 +
    (countsByType.get('mosque') ?? 0) * 0.7 +
    (countsByType.get('market') ?? 0);
  const medicalCount = (countsByType.get('hospital') ?? 0) * 2.5 + (countsByType.get('clinic') ?? 0);
  const retailCount = (countsByType.get('mall') ?? 0) * 2.5 + (countsByType.get('hotel') ?? 0) * 1.5;

  let archetypeTitle = 'Area Komersial & Residensial Campuran';
  let archetypeSummary =
    'Kawasan memiliki kombinasi pergerakan warga lokal dan aktivitas harian yang beragam, cocok untuk usaha kebutuhan berulang (repeat purchase) dengan eksekusi yang rapi.';
  const dominantDrivers: string[] = [];

  const maxScore = Math.max(eduCount, officeTransitCount, residentialCount, medicalCount, retailCount);
  if (maxScore >= 3) {
    if (eduCount === maxScore) {
      archetypeTitle = 'Zona Pendidikan, Kampus & Mahasiswa';
      archetypeSummary =
        'Dominasi kampus/sekolah menciptakan trafik harian tinggi dengan profil konsumen muda yang sensitif harga, suka nongkrong, dan butuh layanan praktis (kuliner cepat, laundry, kopi, barbershop).';
    } else if (officeTransitCount === maxScore) {
      archetypeTitle = 'Koridor Perkantoran & Komuter';
      archetypeSummary =
        'Arus pekerja dan penumpang transit tinggi di jam berangkat, makan siang, dan pulang kerja. Usaha berkecepatan layanan tinggi, paket makan siang, kopi, serta perawatan sore sangat potensial.';
    } else if (medicalCount === maxScore) {
      archetypeTitle = 'Klaster Kesehatan, Klinik & Rumah Sakit';
      archetypeSummary =
        'Keberadaan rumah sakit dan klinik menghasilkan kunjungan stabil sepanjang minggu dari pasien, keluarga penjenguk, dan tenaga medis—sangat kuat untuk apotek, kuliner higienis, dan jasa harian.';
    } else if (retailCount === maxScore) {
      archetypeTitle = 'Pusat Komersial, Mall & Gaya Hidup';
      archetypeSummary =
        'Daya beli dan mobilitas pengunjung tinggi namun ekspektasi kualitas serta biaya sewa cenderung lebih tinggi. Peluang terbaik ada pada niche layanan spesifik yang belum dipenuhi jaringan besar.';
    } else {
      archetypeTitle = 'Kawasan Permukiman & Apartemen Padat';
      archetypeSummary =
        'Basis pelanggan warga tetap tinggi dan loyal untuk kebutuhan rutin mingguan (laundry, sembako, bengkel, pet shop, klinik, bakery keluarga) dengan ketergantungan lebih rendah pada musim liburan.';
    }
  } else if (totalCrossSectorBusinesses >= 85) {
    archetypeTitle = 'Koridor Ritel Perkotaan Aktif';
    archetypeSummary =
      'Tingginya jumlah usaha aktif lintas sektor menandakan daya beli & lalu lintas riil sudah terbentuk kuat. Fokuskan pemilihan usaha pada sektor yang masih kosong di tengah keramaian komersial ini.';
  } else {
    archetypeTitle = 'Kawasan Berkembang (Emerging Neighborhood)';
    archetypeSummary =
      'Kepadatan komersial lintas sektor masih longgar sehingga biaya sewa umumnya lebih efisien. Usaha kebutuhan pokok/harian dan layanan esensial menjadi pilihan paling aman untuk membuka pasar.';
  }

  if (eduCount >= 2) dominantDrivers.push('Kampus & Sekolah');
  if (officeTransitCount >= 2) dominantDrivers.push('Perkantoran & Transit');
  if (residentialCount >= 2) dominantDrivers.push('Permukiman & Apartemen');
  if (medicalCount >= 2) dominantDrivers.push('Rumah Sakit & Klinik');
  if (retailCount >= 2) dominantDrivers.push('Mall, Hotel & Pusat Belanja');
  if (dominantDrivers.length === 0) {
    dominantDrivers.push(
      totalCrossSectorBusinesses >= 60 ? 'Koridor Jalan Komersial Aktif' : 'Permukiman Lokal Sekitar'
    );
  }

  const commercialVibrancy: LocationDnaProfile['commercialVibrancy'] =
    totalCrossSectorBusinesses >= 110 || anchors.length >= 18
      ? 'Tinggi'
      : totalCrossSectorBusinesses >= 45 || anchors.length >= 6
        ? 'Menengah'
        : 'Berkembang';

  const anchorBreakdown = [...countsByType.entries()]
    .map(([type, count]) => ({ type, label: ANCHOR_LABELS[type], count }))
    .sort((a, b) => b.count - a.count);

  return {
    archetypeTitle,
    archetypeSummary,
    dominantDrivers,
    commercialVibrancy,
    totalCrossSectorBusinesses,
    totalAnchorsFound: anchors.length,
    anchorBreakdown,
  };
}

function pickRecommendedTier(dna: LocationDnaProfile, categoryId: string): PriceTier {
  if (dna.archetypeTitle.includes('Kampus')) return 'ekonomis';
  if (dna.archetypeTitle.includes('Mall') || dna.archetypeTitle.includes('Gaya Hidup')) {
    return categoryId === 'toko_sembako' ? 'menengah' : 'premium';
  }
  return 'menengah';
}

function pickConceptForDna(catId: string, dna: LocationDnaProfile): SectorConceptGuide & { chosenConcept: string } {
  const guide = SECTOR_CONCEPT_GUIDES[catId] ?? SECTOR_CONCEPT_GUIDES.coffee_shop;
  let chosenConcept = guide.defaultConcept;
  if (dna.archetypeTitle.includes('Kampus')) chosenConcept = guide.campusAngle;
  else if (dna.archetypeTitle.includes('Perkantoran')) chosenConcept = guide.officeAngle;
  else if (dna.archetypeTitle.includes('Kesehatan')) chosenConcept = guide.medicalAngle;
  else if (dna.archetypeTitle.includes('Permukiman')) chosenConcept = guide.residentialAngle;
  return { ...guide, chosenConcept };
}

export function buildOpportunityDiscovery(input: {
  locationQuery: string;
  locationDisplayName: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  monthlyRentBudgetIdr?: number;
  byCategoryId: Record<string, RawCompetitor[]>;
  sectorStatus?: Record<string, ScanStatus>;
  primarySource?: DataProvenance['primarySource'];
  anchors: AnchorPOI[];
  anchorFetchUnavailable: boolean;
  primarySourceLabel: string;
  anchorSourceLabel: string;
  durationMs: number;
  notes: string[];
}): OpportunityDiscoveryResult {
  const presetCategories = BUSINESS_CATEGORIES.filter((c) => c.id !== 'custom');
  const areaKm2 = Number((Math.PI * Math.pow(input.radiusMeters / 1000, 2)).toFixed(2));

  const verified: Record<string, RawCompetitor[]> = {};
  const sectorQuality: SectorQuality[] = [];
  const businesses = new Set<string>();
  for (const cat of presetCategories) {
    if (input.sectorStatus && input.sectorStatus[cat.id] !== 'success') continue;
    verified[cat.id] = distinctPlaces(input.byCategoryId[cat.id] ?? []).filter(c =>
      haversineMeters(input.lat, input.lng, c.lat, c.lng) <= input.radiusMeters &&
      !classifyProductSimilarity(c, cat).isIrrelevant);
    for (const c of verified[cat.id]) {
      if (!c.isPermanentlyClosed) businesses.add([c.name.toLowerCase(), c.lat.toFixed(5), c.lng.toFixed(5)].join('|'));
    }
  }
  const totalCrossSectorBusinesses = businesses.size;
  const locationDna = buildLocationDna(input.anchors, totalCrossSectorBusinesses);

  const rawOpportunities = presetCategories.flatMap(
    (cat: BusinessCategoryConfig): BusinessOpportunityItem[] => {
      const ownRaw = verified[cat.id] ?? [];
      const scanStatus = input.sectorStatus
        ? input.sectorStatus[cat.id] ?? 'failed'
        : Array.isArray(input.byCategoryId[cat.id]) ? 'success' : 'failed';
      // Sibling listings cannot validate an empty or failed primary search.
      if (!ownRaw.some(c => !c.isPermanentlyClosed)) {
        sectorQuality.push({ categoryId: cat.id, label: cat.shortLabel, ...assessEvidence(scanStatus, 0, false) });
        return [];
      }
      const sectorRaw = mergeCrossSectorSubstitutes(cat.id, ownRaw, verified);
      const recommendedPriceTier = pickRecommendedTier(locationDna, cat.id);

      // Run full Location Assessment engine for this exact sector at this exact point!
      const assessment = runLocationAssessment({
        businessCategory: cat,
        locationQuery: input.locationQuery,
        locationDisplayName: input.locationDisplayName,
        lat: input.lat,
        lng: input.lng,
        radiusMeters: input.radiusMeters,
        targetPriceTier: recommendedPriceTier,
        monthlyRentBudgetIdr: input.monthlyRentBudgetIdr,
        rawCompetitors: sectorRaw,
        anchors: selectSectorAnchors(input.anchors, cat),
        anchorFetchUnavailable: input.anchorFetchUnavailable,
        provenance: {
          primarySource: input.primarySource ?? 'google_maps_scrape',
          scanStatus,
          primarySourceLabel: input.primarySourceLabel,
          anchorSourceLabel: input.anchorSourceLabel,
          searchQueryUsed: cat.primarySearchQuery,
          scrapedAtIso: new Date().toISOString(),
          durationMs: input.durationMs,
          totalRawFound: sectorRaw.length,
          notes: [],
          usedFallback: false,
        },
      });

      sectorQuality.push({ categoryId: cat.id, label: cat.shortLabel, ...assessment.quality });
      if (!canScore(assessment)) return [];
      const idealAnchorsMatched = assessment.anchors.filter(a => a.isIdealForBusiness);
      const churn = assessment.marketChurn;

      // Pillar 1: White-Space Supply Gap (32%) — rewards low saturation & empty Ring 1,
      // BUT penalizes permanently closed similar shops so a "market graveyard" cannot score 98/100!
      const satScore = clamp(Math.round((1 - Math.min(1.6, assessment.saturationRatio) / 1.6) * 100), 5, 98);
      const ring1Bonus =
        assessment.rings[0].count === 0
          ? 14
          : assessment.rings[0].count === 1
            ? 4
            : -Math.min(20, assessment.rings[0].count * 5);
      const distBonus =
        assessment.nearestCompetitorMeters === null
          ? 12
          : assessment.nearestCompetitorMeters >= cat.minSafeDistanceMeters * 2
            ? 8
            : assessment.nearestCompetitorMeters < cat.minSafeDistanceMeters
              ? -12
              : 0;
      const churnWhiteSpacePenalty = Math.min(
        30,
        churn.closedRing1Count * 11 +
          (churn.totalClosedInRadius - churn.closedRing1Count) * 4 +
          churn.closedChainCount * 6
      );
      // Wide-radius safeguard for impulse/micro-catchment sectors (e.g. Minuman & Es Krim scanned at 5-25 km):
      // Prevents wide-area sampling dilution from letting an impulse sector score 95+ falsely
      const isWideImpulse =
        Boolean(cat.isImpulseMicroBusiness) && input.radiusMeters > cat.microCatchmentRadiusMeters;
      const wideImpulseWhiteSpaceCap = isWideImpulse ? 78 : 98;
      const wideImpulseCautionPenalty =
        isWideImpulse && input.radiusMeters >= 4000 ? 6 : isWideImpulse ? 3 : 0;

      const whiteSpaceScore = clamp(
        Math.round(satScore + ring1Bonus + distBonus - churnWhiteSpacePenalty - wideImpulseCautionPenalty),
        6,
        wideImpulseWhiteSpaceCap
      );

      // Pillar 2: Anchor & Location DNA Synergy Fit (28%)
      let anchorFitScore = 58;
      if (!input.anchorFetchUnavailable && input.anchors.length > 0) {
        const closeIdeal = idealAnchorsMatched.filter(
          (a) => a.distanceMeters <= Math.max(600, input.radiusMeters * 0.6)
        ).length;
        anchorFitScore = clamp(
          Math.round(38 + Math.min(58, closeIdeal * 11 + (idealAnchorsMatched.length - closeIdeal) * 5)),
          32,
          96
        );
      } else {
        // When OSM Overpass is busy, infer ecosystem fit from overall cross-sector commercial vibrancy
        const vibrancyBase =
          locationDna.commercialVibrancy === 'Tinggi'
            ? 74
            : locationDna.commercialVibrancy === 'Menengah'
              ? 64
              : 54;
        // Essential daily services perform stronger even in emerging neighborhoods
        const essentialBonus = ['laundry', 'toko_sembako', 'warung_makan', 'barbershop', 'apotek', 'bengkel_cuci'].includes(
          cat.id
        )
          ? 10
          : 0;
        anchorFitScore = clamp(vibrancyBase + essentialBonus, 44, 88);
      }

      // Pillar 3: Barrier-to-Entry & Incumbent Weakness (22%)
      const p2Incumbent = assessment.parameters.find((p) => p.id === 'incumbent_dominance')?.score ?? 60;
      const p3QualityGap = assessment.parameters.find((p) => p.id === 'quality_gap')?.score ?? 65;
      const entryEaseScore = clamp(Math.round(p2Incumbent * 0.58 + p3QualityGap * 0.42), 10, 96);

      // Pillar 4: Financial ROI & BEP Speed (18%) — runs real UMKM unit economics simulator!
      const defaultFin = getDefaultFinancialInputs(assessment);
      const sim = runFinancialSimulation(assessment, defaultFin);
      if (!sim.projected) return [];
      const realistic = sim.scenarios[1];
      let financialRoiScore = 45;
      if (realistic.monthlyNetProfitIdr <= 0) {
        financialRoiScore = 18;
      } else {
        const marginPts = clamp(realistic.netMarginPct * 2.1, 10, 48);
        const paybackPts =
          realistic.paybackMonths !== null
            ? clamp(48 - realistic.paybackMonths * 1.8, 8, 48)
            : 12;
        const safetyPts =
          realistic.estimatedDailyOrders > sim.bepDailyOrders * 1.25 ? 8 : 0;
        const maxRoiScore = cat.isImpulseMicroBusiness ? 84 : 96;
        financialRoiScore = clamp(Math.round(marginPts + paybackPts + safetyPts), 18, maxRoiScore);
      }

      // Weighted Opportunity Score (0-100)
      const opportunityScore = clamp(
        Math.round(
          whiteSpaceScore * 0.32 +
            anchorFitScore * 0.28 +
            entryEaseScore * 0.22 +
            financialRoiScore * 0.18
        ),
        8,
        97
      );

      const opportunityGrade: BusinessOpportunityItem['opportunityGrade'] =
        opportunityScore >= 82
          ? 'A'
          : opportunityScore >= 75
            ? 'B+'
            : opportunityScore >= 68
              ? 'B'
              : opportunityScore >= 60
                ? 'C+'
                : opportunityScore >= 50
                  ? 'C'
                  : opportunityScore >= 38
                    ? 'D'
                    : 'E';

      const status: OpportunityStatus =
        opportunityScore >= 74 &&
        assessment.cannibalizationIndex <= 48 &&
        churn.riskLevel !== 'tinggi'
          ? 'sangat_ideal'
          : opportunityScore >= 60 && assessment.cannibalizationIndex <= 64
            ? 'potensial'
            : opportunityScore >= 46
              ? 'selektif'
              : 'hindari';

      let archetype: OpportunityArchetype;
      if (
        churn.closedRing1Count >= 1 ||
        churn.closedChainCount >= 1 ||
        (churn.totalClosedInRadius >= 2 && churn.churnRatePct >= 20)
      ) {
        archetype = 'Bekas Gerai Tutup (Waspada)';
      } else if (assessment.competitors.length <= 2 && assessment.rings[0].count === 0 && churn.totalClosedInRadius === 0) {
        archetype = 'Blue Ocean Murni';
      } else if (assessment.saturationRatio <= 0.55 && assessment.cannibalizationIndex <= 48) {
        archetype = 'Celah Pasar Terbuka';
      } else if (
        assessment.vulnerableCompetitorCount >= 2 &&
        assessment.cannibalizationIndex <= 68
      ) {
        archetype = 'Peluang Arbitrase Kualitas';
      } else if (assessment.cannibalizationIndex <= 72) {
        archetype = 'Pasar Selektif (Butuh Niche)';
      } else {
        archetype = 'Red Ocean (Hindari)';
      }

      const nearest = assessment.competitors[0] ?? null;
      const strongest =
        [...assessment.competitors].sort((a, b) => (b.huffCaptureSharePct ?? 0) - (a.huffCaptureSharePct ?? 0))[0] ??
        null;

      const conceptGuide = pickConceptForDna(cat.id, locationDna);

      // Deep Analysis Narrative (100% deterministic, citing real scraped competitors & anchors!)
      const whyIdealHeadline =
        status === 'sangat_ideal'
          ? `${cat.shortLabel} sangat ideal di titik ini: hanya ada ${assessment.competitors.length} pesaing (${assessment.rings[0].count} di Ring 1) dengan risiko kanibalisasi rendah (${assessment.cannibalizationIndex}/100) dan simulasi laba moderat Rp${(
              realistic.monthlyNetProfitIdr / 1_000_000
            ).toFixed(1)} jt/bln.`
          : status === 'potensial'
            ? `${cat.shortLabel} memiliki ruang masuk yang sehat (${assessment.competitors.length} pesaing, saturasi ${assessment.saturationRatio}x) dan cocok dengan karakter ${locationDna.archetypeTitle}.`
            : status === 'selektif'
              ? `${cat.shortLabel} mulai ramai (${assessment.competitors.length} pesaing, kanibalisasi ${assessment.cannibalizationIndex}/100) — hanya layak jika Anda membawa konsep pembeda tajam.`
              : `${cat.shortLabel} sudah terlalu padat di lokasi ini (${assessment.competitors.length} pesaing, ${assessment.rings[0].count} di Ring 1, kanibalisasi ${assessment.cannibalizationIndex}/100) — sebaiknya pilih sektor lain yang lebih longgar.`;

      const directCompetitorCount = assessment.competitors.filter(
        (c) => c.similarityType === 'langsung'
      ).length;
      const similarCompetitorCount = assessment.competitors.filter(
        (c) => c.similarityType === 'serupa'
      ).length;

      const closedGapNote =
        churn.totalClosedInRadius > 0
          ? ` Perhatian (Anti-Survivorship Bias): terdeteksi ${churn.totalClosedInRadius} gerai berstatus Tutup Permanen (${churn.closedRing1Count} di Ring 1, proporsi tutup ${churn.churnRatePct}%), sehingga skor kekosongan sudah diturunkan −${churnWhiteSpacePenalty} poin agar bekas gerai tutup tidak dianggap Blue Ocean semu.`
          : '';

      const similaritySplitNote =
        similarCompetitorCount > 0
          ? ` (${directCompetitorCount} pesaing langsung + ${similarCompetitorCount} produk serupa/substitusi lintas kategori)`
          : '';

      const supplyGapAnalysis =
        (assessment.competitors.length === 0
          ? `Tidak ditemukan satu pun gerai aktif ${cat.shortLabel} dalam radius ${fmtDist(
              input.radiusMeters
            )} (${areaKm2} km²). Pastikan kekosongan ini bukan karena minim permintaan atau bekas gerai tutup yang profilnya sudah terhapus dari Google Maps.`
          : `Terdapat ${assessment.competitors.length} gerai aktif ${cat.shortLabel}${similaritySplitNote} di radius ${fmtDist(
              input.radiusMeters
            )} (Ring 1 Inti: ${assessment.rings[0].count}, Ring 2: ${assessment.rings[1].count}, Ring 3: ${
              assessment.rings[2].count
            }) dengan rasio saturasi ${assessment.saturationRatio}x dari batas jenuh kategori (${
              cat.saturationThresholdPerKm2
            } unit/km²). Pesaing terdekat adalah ${nearest!.name} berjarak ${fmtDist(
              nearest!.distanceMeters
            )} (batas aman kategori ≥${fmtDist(cat.minSafeDistanceMeters)}).`) + closedGapNote;

      const survivorshipNote =
        churn.totalClosedInRadius > 0
          ? `Terdeteksi ${churn.totalClosedInRadius} gerai sejenis berstatus Tutup Permanen (${churn.closedRing1Count} di Ring 1 · proporsi tutup ${churn.churnRatePct}%), di antaranya ${churn.closedCompetitors
              .slice(0, 3)
              .map((c) => `${c.name} (${fmtDist(c.distanceMeters)})`)
              .join(', ')}. Selidiki penyebab gerai sebelumnya tutup (sewa, akses parkir, atau sepi pembeli) sebelum eksekusi.`
          : `Transparansi Bias Data: 0 listing berstatus "Tutup permanen" muncul di sensus Google Maps sektor ini. Namun gerai tutup yang profilnya sudah dihapus total dari Google Maps tidak terekam — wajib cek ruko kosong & riwayat usaha ${cat.shortLabel} yang pernah tutup dalam radius 500m–1 km di lapangan.`;

      const anchorSynergyAnalysis =
        idealAnchorsMatched.length > 0
          ? `Dukungan trafik sangat relevan: ditemukan ${idealAnchorsMatched.length} generator trafik ideal untuk ${
              cat.shortLabel
            }, di antaranya ${idealAnchorsMatched
              .slice(0, 3)
              .map((a) => `${a.name} (${a.typeLabel}, ${fmtDist(a.distanceMeters)})`)
              .join(', ')}. Karakter "${locationDna.archetypeTitle}" cocok dengan profil pembelian harian bisnis ini.`
          : `Aktivitas komersial lintas sektor sekitar (${totalCrossSectorBusinesses} usaha terdeteksi) mencerminkan wilayah ${locationDna.archetypeTitle}. Untuk ${cat.shortLabel}, akuisisi pelanggan dapat bertumpu pada warga sekitar, visibilitas jalan utama, serta aplikasi pesan-antar (${cat.deliverySensitivity.toLowerCase()}).`;

      const competitorWeaknessAnalysis =
        assessment.competitors.length === 0
          ? 'Belum ada pemain incumbent maupun jaringan franchise nasional yang mengunci loyalitas pelanggan di radius ini.'
          : `${
              assessment.chainCompetitorCount === 0
                ? 'Belum terdeteksi jaringan/franchise nasional di radius ini — persaingan masih didominasi pemain independen.'
                : `Terdeteksi ${assessment.chainCompetitorCount} gerai franchise nasional sehingga Anda wajib menghindari perang harga langsung.`
            } ${
              assessment.vulnerableCompetitorCount > 0
                ? `Terdapat ${assessment.vulnerableCompetitorCount} pesaing rentan (rating <4,2★ atau ulasan <30) yang pelanggannya paling mudah diserap.`
                : assessment.averageCompetitorRating !== null
                  ? `Rata-rata rating pesaing cukup baik (${assessment.averageCompetitorRating.toFixed(2)}★).`
                  : ''
            }${
              strongest
                ? ` Pesaing paling dominan yang perlu dipantau adalah ${strongest.name} (${fmtDist(
                    strongest.distanceMeters
                  )}${strongest.rating ? `, ${strongest.rating.toFixed(1)}★ · ${strongest.reviewCount.toLocaleString('id-ID')} ulasan` : ''}).`
                : ''
            }`;

      const wideRadiusWarning = isWideImpulse
        ? `Radius sensus ${(input.radiusMeters / 1000).toFixed(1).replace('.', ',')} km melampaui jangkauan impulsif efektif ${
            cat.shortLabel
          } (≤${(cat.microCatchmentRadiusMeters / 1000).toFixed(1).replace('.', ',')} km). Skor kekosongan dan asumsi permintaan telah dikalibrasi konservatif pada zona mikro inti agar tidak terdistorsi; uji ulang di radius 1–1,5 km sebelum sewa ruko.`
        : undefined;

      return [{
        rank: 0,
        categoryId: cat.id,
        categoryLabel: cat.label,
        shortLabel: cat.shortLabel,
        description: cat.description,
        typicalTicketIdr: cat.typicalTicketIdr,
        deliverySensitivity: cat.deliverySensitivity,
        opportunityScore,
        opportunityGrade,
        status,
        archetype,
        pillars: {
          whiteSpaceScore,
          anchorFitScore,
          entryEaseScore,
          financialRoiScore,
        },
        competitorCount: assessment.competitors.length,
        directCompetitorCount,
        similarCompetitorCount,
        ring1Count: assessment.rings[0].count,
        ring2Count: assessment.rings[1].count,
        ring3Count: assessment.rings[2].count,
        saturationRatio: assessment.saturationRatio,
        cannibalizationIndex: assessment.cannibalizationIndex,
        nearestCompetitorMeters: assessment.nearestCompetitorMeters,
        nearestCompetitorName: nearest?.name ?? null,
        strongestCompetitorName: strongest?.name ?? null,
        averageRating: assessment.averageCompetitorRating,
        totalReviews: assessment.totalMarketReviews,
        chainCount: assessment.chainCompetitorCount,
        vulnerableCount: assessment.vulnerableCompetitorCount,
        closedCount: churn.totalClosedInRadius,
        closedRing1Count: churn.closedRing1Count,
        closedChainCount: churn.closedChainCount,
        churnRatePct: churn.churnRatePct,
        closedExamples: churn.closedCompetitors.slice(0, 5).map((c) => ({
          name: c.name,
          distanceMeters: c.distanceMeters,
          isChainBrand: c.isChainBrand,
        })),
        survivorshipNote,
        wideRadiusWarning,
        idealAnchorsMatched: idealAnchorsMatched.slice(0, 6),
        recommendedPriceTier,
        financialPreview: {
          estimatedDailyOrders: realistic.estimatedDailyOrders,
          bepDailyOrders: sim.bepDailyOrders,
          monthlyRevenueIdr: realistic.monthlyRevenueIdr,
          monthlyNetProfitIdr: realistic.monthlyNetProfitIdr,
          netMarginPct: realistic.netMarginPct,
          paybackMonths: realistic.paybackMonths,
          maxSafeMonthlyRentIdr: sim.maxSafeMonthlyRentIdr,
        },
        deepAnalysis: {
          whyIdealHeadline,
          supplyGapAnalysis,
          anchorSynergyAnalysis,
          competitorWeaknessAnalysis,
          recommendedConcept: conceptGuide.chosenConcept,
          first90DaysPlan: [...conceptGuide.first90Days],
          keyRisks:
            churn.totalClosedInRadius > 0
              ? [
                  `Risiko Market Graveyard: ${churn.totalClosedInRadius} gerai sejenis terdeteksi Tutup Permanen di radius ini — audit penyebab tutup sebelum sewa tempat.`,
                  ...conceptGuide.keyRisks,
                ]
              : [...conceptGuide.keyRisks],
        },
      }];
    }
  );

  // Sort by Opportunity Score descending (tie-break: lower cannibalizationIndex)
  rawOpportunities.sort((a, b) => {
    if (b.opportunityScore !== a.opportunityScore) return b.opportunityScore - a.opportunityScore;
    return a.cannibalizationIndex - b.cannibalizationIndex;
  });

  const ranked = rawOpportunities.map((item, idx) => ({ ...item, rank: idx + 1 }));
  const topRecommended = ranked.filter(o => o.status === 'sangat_ideal' || o.status === 'potensial').slice(0, 3);
  const avoidCategories = ranked.filter(o => o.status === 'hindari' || o.cannibalizationIndex > 65)
    .sort((a, b) => b.cannibalizationIndex - a.cannibalizationIndex || a.opportunityScore - b.opportunityScore)
    .slice(0, 3);

  return {
    id: crypto.randomUUID(),
    location: {
      query: input.locationQuery,
      displayName: input.locationDisplayName,
      lat: input.lat,
      lng: input.lng,
      radiusMeters: input.radiusMeters,
      areaKm2,
    },
    monthlyRentBudgetIdr: input.monthlyRentBudgetIdr,
    locationDna,
    opportunities: ranked,
    topRecommended,
    avoidCategories,
    anchors: input.anchors,
    provenance: {
      primarySourceLabel: input.primarySourceLabel,
      anchorSourceLabel: input.anchorSourceLabel,
      sectorQuality,
      sectorsScanned: sectorQuality.filter(q => q.status !== 'failed').length,
      totalBusinessesScanned: totalCrossSectorBusinesses,
      durationMs: input.durationMs,
      scrapedAtIso: new Date().toISOString(),
      notes: input.notes,
    },
  };
}


// Only promote candidates actually checked. A failed check cannot promote the next
// unverified sector by accident when the final ranking changes.
export async function verifyLeadingSectors(
  input: Parameters<typeof buildOpportunityDiscovery>[0],
  collect: (candidate: BusinessOpportunityItem, position: number) => Promise<ScrapeResult>,
) {
  const preliminary = buildOpportunityDiscovery(input);
  const byCategoryId = { ...input.byCategoryId };
  const sectorStatus: Record<string, ScanStatus> = input.sectorStatus ? { ...input.sectorStatus } :
    Object.fromEntries(Object.keys(input.byCategoryId).map(id => [id, 'success']));
  const checks: SectorCheck[] = [];
  for (const [index, item] of preliminary.opportunities.slice(0, 3).entries()) {
    const id = item.categoryId;
    let status: ScanStatus = 'failed';
    let report;
    try {
      const scan = await collect(item, index + 1);
      report = scan.report;
      status = scan.primarySource === input.primarySource ? scan.scanStatus : 'partial';
      byCategoryId[id] = scan.competitors;
    } catch {
      byCategoryId[id] = [];
    }
    sectorStatus[id] = status;
    checks.push({ id, label: item.shortLabel, before: item.competitorCount, after: null, status, report });
  }
  const final = buildOpportunityDiscovery({ ...input, byCategoryId, sectorStatus });
  for (const check of checks) {
    check.after = final.opportunities.find(item => item.categoryId === check.id)?.competitorCount ?? null;
  }
  final.topRecommended = final.opportunities.filter(item =>
    checks.some(check => check.id === item.categoryId && check.status === 'success') &&
    (item.status === 'sangat_ideal' || item.status === 'potensial'));
  for (const item of final.opportunities) {
    if (checks.some(c => c.id === item.categoryId && c.status === 'success')) continue;
    item.status = 'unverified';
    item.deepAnalysis.whyIdealHeadline = 'Hasil sensus awal. Jalankan analisis lokasi untuk memeriksa persaingan sebelum mengambil keputusan.';
  }
  final.avoidCategories = final.avoidCategories.filter(item => item.status !== 'unverified');
  final.provenance.checks = checks;
  return final;
}
