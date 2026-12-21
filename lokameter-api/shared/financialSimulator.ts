import { canScore } from './assessment.ts';
import type {
  AssessmentResult,
  FinancialScenario,
  FinancialSimulationInputs,
  FinancialSimulationResult,
  PriceTier,
} from './types.ts';
import { getCategoryById } from './categories.ts';

interface CategoryEconomicsProfile {
  aovByTier: Record<PriceTier, number>;
  cogsPct: number;
  baseDailyOrders: number; // Conservative benchmark daily transactions for an independent Indonesian UMKM outlet
  /** Seasonal/rainy-day & post-hype conservatism factor (1.0 = stable essential, <1.0 = impulse/weather sensitive) */
  seasonalityFactor: number;
  defaultRentIdr: number;
  defaultPayrollIdr: number;
  defaultUtilitiesMarketingIdr: number;
  defaultCapexIdr: number;
  operatingDays: number;
}

const CATEGORY_ECONOMICS: Record<string, CategoryEconomicsProfile> = {
  coffee_shop: {
    aovByTier: { ekonomis: 19_000, menengah: 32_000, premium: 55_000 },
    cogsPct: 36,
    baseDailyOrders: 54,
    seasonalityFactor: 0.93,
    defaultRentIdr: 8_500_000,
    defaultPayrollIdr: 9_000_000,
    defaultUtilitiesMarketingIdr: 3_500_000,
    defaultCapexIdr: 140_000_000,
    operatingDays: 28,
  },
  warung_makan: {
    aovByTier: { ekonomis: 18_000, menengah: 30_000, premium: 62_000 },
    cogsPct: 50,
    baseDailyOrders: 70,
    seasonalityFactor: 0.97,
    defaultRentIdr: 6_500_000,
    defaultPayrollIdr: 8_500_000,
    defaultUtilitiesMarketingIdr: 3_000_000,
    defaultCapexIdr: 95_000_000,
    operatingDays: 28,
  },
  minuman_boba: {
    // Conservative UMKM calibration: accounts for cup/sealer/ojol promo COGS, freezer/soft-serve electricity,
    // rainy-season volume drop, and post-hype normalization!
    aovByTier: { ekonomis: 12_000, menengah: 20_000, premium: 35_000 },
    cogsPct: 45,
    baseDailyOrders: 54,
    seasonalityFactor: 0.86,
    defaultRentIdr: 5_000_000,
    defaultPayrollIdr: 5_500_000,
    defaultUtilitiesMarketingIdr: 3_000_000,
    defaultCapexIdr: 85_000_000,
    operatingDays: 28,
  },
  barbershop: {
    aovByTier: { ekonomis: 25_000, menengah: 48_000, premium: 90_000 },
    cogsPct: 16,
    baseDailyOrders: 22,
    seasonalityFactor: 0.98,
    defaultRentIdr: 5_500_000,
    defaultPayrollIdr: 8_000_000,
    defaultUtilitiesMarketingIdr: 2_000_000,
    defaultCapexIdr: 85_000_000,
    operatingDays: 26,
  },
  laundry: {
    aovByTier: { ekonomis: 22_000, menengah: 32_000, premium: 55_000 },
    cogsPct: 26,
    baseDailyOrders: 30,
    seasonalityFactor: 1.0,
    defaultRentIdr: 4_500_000,
    defaultPayrollIdr: 5_500_000,
    defaultUtilitiesMarketingIdr: 3_200_000,
    defaultCapexIdr: 95_000_000,
    operatingDays: 28,
  },
  apotek: {
    aovByTier: { ekonomis: 45_000, menengah: 72_000, premium: 120_000 },
    cogsPct: 72,
    baseDailyOrders: 48,
    seasonalityFactor: 1.0,
    defaultRentIdr: 8_000_000,
    defaultPayrollIdr: 11_000_000,
    defaultUtilitiesMarketingIdr: 2_800_000,
    defaultCapexIdr: 180_000_000,
    operatingDays: 30,
  },
  klinik_gigi: {
    aovByTier: { ekonomis: 280_000, menengah: 480_000, premium: 950_000 },
    cogsPct: 38,
    baseDailyOrders: 7,
    seasonalityFactor: 0.98,
    defaultRentIdr: 12_000_000,
    defaultPayrollIdr: 22_000_000,
    defaultUtilitiesMarketingIdr: 5_500_000,
    defaultCapexIdr: 320_000_000,
    operatingDays: 26,
  },
  toko_sembako: {
    aovByTier: { ekonomis: 35_000, menengah: 55_000, premium: 105_000 },
    cogsPct: 84,
    baseDailyOrders: 78,
    seasonalityFactor: 1.0,
    defaultRentIdr: 5_500_000,
    defaultPayrollIdr: 5_500_000,
    defaultUtilitiesMarketingIdr: 2_200_000,
    defaultCapexIdr: 120_000_000,
    operatingDays: 30,
  },
  bengkel_cuci: {
    aovByTier: { ekonomis: 45_000, menengah: 95_000, premium: 220_000 },
    cogsPct: 44,
    baseDailyOrders: 22,
    seasonalityFactor: 0.96,
    defaultRentIdr: 7_000_000,
    defaultPayrollIdr: 10_000_000,
    defaultUtilitiesMarketingIdr: 2_800_000,
    defaultCapexIdr: 130_000_000,
    operatingDays: 27,
  },
  bakery_kue: {
    aovByTier: { ekonomis: 28_000, menengah: 52_000, premium: 110_000 },
    cogsPct: 44,
    baseDailyOrders: 40,
    seasonalityFactor: 0.95,
    defaultRentIdr: 8_000_000,
    defaultPayrollIdr: 10_500_000,
    defaultUtilitiesMarketingIdr: 3_500_000,
    defaultCapexIdr: 155_000_000,
    operatingDays: 28,
  },
  pet_shop: {
    aovByTier: { ekonomis: 65_000, menengah: 115_000, premium: 210_000 },
    cogsPct: 62,
    baseDailyOrders: 20,
    seasonalityFactor: 0.98,
    defaultRentIdr: 6_500_000,
    defaultPayrollIdr: 7_500_000,
    defaultUtilitiesMarketingIdr: 2_500_000,
    defaultCapexIdr: 135_000_000,
    operatingDays: 28,
  },
  gym_fitness: {
    aovByTier: { ekonomis: 180_000, menengah: 360_000, premium: 750_000 },
    cogsPct: 14,
    baseDailyOrders: 6, // equivalent daily membership signups/renewals
    seasonalityFactor: 0.95,
    defaultRentIdr: 18_000_000,
    defaultPayrollIdr: 16_000_000,
    defaultUtilitiesMarketingIdr: 6_500_000,
    defaultCapexIdr: 420_000_000,
    operatingDays: 30,
  },
  custom: {
    aovByTier: { ekonomis: 25_000, menengah: 50_000, premium: 120_000 },
    cogsPct: 46,
    baseDailyOrders: 38,
    seasonalityFactor: 0.94,
    defaultRentIdr: 6_500_000,
    defaultPayrollIdr: 7_500_000,
    defaultUtilitiesMarketingIdr: 2_500_000,
    defaultCapexIdr: 100_000_000,
    operatingDays: 28,
  },
};

export function getDefaultFinancialInputs(result: AssessmentResult): FinancialSimulationInputs {
  const profile = CATEGORY_ECONOMICS[result.businessCategoryId] ?? CATEGORY_ECONOMICS.custom;
  const tierFactor =
    result.targetPriceTier === 'ekonomis' ? 0.8 : result.targetPriceTier === 'premium' ? 1.35 : 1.0;

  return {
    avgOrderValueIdr: profile.aovByTier[result.targetPriceTier],
    cogsPct: profile.cogsPct,
    monthlyRentIdr:
      result.monthlyRentBudgetIdr && result.monthlyRentBudgetIdr > 0
        ? result.monthlyRentBudgetIdr
        : Math.round((profile.defaultRentIdr * tierFactor) / 500_000) * 500_000,
    monthlyPayrollIdr: Math.round((profile.defaultPayrollIdr * tierFactor) / 500_000) * 500_000,
    monthlyUtilitiesMarketingIdr:
      Math.round((profile.defaultUtilitiesMarketingIdr * tierFactor) / 250_000) * 250_000,
    initialCapexIdr: Math.round((profile.defaultCapexIdr * tierFactor) / 5_000_000) * 5_000_000,
    operatingDaysPerMonth: profile.operatingDays,
  };
}

export function runFinancialSimulation(
  result: AssessmentResult,
  inputs: FinancialSimulationInputs
) {
  const profile = CATEGORY_ECONOMICS[result.businessCategoryId] ?? CATEGORY_ECONOMICS.custom;

  const aov = Math.max(1, inputs.avgOrderValueIdr);
  const cogsPct = Math.max(0, Math.min(92, inputs.cogsPct));
  const opDays = Math.max(1, Math.min(31, inputs.operatingDaysPerMonth));
  const rent = Math.max(0, inputs.monthlyRentIdr);
  const payroll = Math.max(0, inputs.monthlyPayrollIdr);
  const utilities = Math.max(0, inputs.monthlyUtilitiesMarketingIdr);
  const capex = Math.max(0, inputs.initialCapexIdr);

  // Use integer basis points and round only once, after calculating the required volume.
  const marginBps = 10_000 - Math.round(cogsPct * 100);
  const marginUnits = aov * marginBps;
  const contributionMarginPct = marginBps / 100;
  const contributionMarginPerOrderIdr = marginUnits / 10_000;
  const totalMonthlyFixedCostIdr = rent + payroll + utilities;
  const bepMonthlyOrders = Math.ceil(totalMonthlyFixedCostIdr * 10_000 / marginUnits);
  const bepDailyOrders = Math.ceil(bepMonthlyOrders / opDays);
  const bepMonthlyRevenueIdr = bepMonthlyOrders * aov;
  const breakEven = {
    contributionMarginPerOrderIdr, contributionMarginPct, totalMonthlyFixedCostIdr,
    bepMonthlyOrders, bepDailyOrders, bepMonthlyRevenueIdr,
  };
  if (!canScore(result)) {
    return { ...breakEven, projected: false as const, scenarios: [], financialVerdict: null };
  }

  // Location-adjusted traffic & cannibalization factor (100% deterministic from LokaMeter spatial scores)
  // Includes conservative calibration for impulse weather/post-hype drops, closed-shop churn, & wide-radius scans!
  const categoryCfg = getCategoryById(result.businessCategoryId);
  const isWideImpulseScan =
    Boolean(categoryCfg.isImpulseMicroBusiness) &&
    result.location.radiusMeters > categoryCfg.microCatchmentRadiusMeters;

  const feasibilityFactor = 0.62 + (result.feasibilityScore / 100) * 0.58; // ~0.65 - 1.20 (more conservative)
  const cannibalizationDragPct = Math.round(Math.max(5, Math.min(46, result.cannibalizationIndex * 0.46)));
  const demandValidationBoost =
    result.totalMarketReviews >= 1500 ? 1.08 : result.totalMarketReviews >= 400 ? 1.02 : 0.92;


  // Penalize projected volume conservatively when permanently closed similar shops exist nearby
  const churnDragFactor =
    result.marketChurn?.riskLevel === 'tinggi'
      ? 0.82
      : (result.marketChurn?.totalClosedInRadius ?? 0) > 0
        ? 0.91
        : 1.0;

  // Prevent wide-radius (5-25 km) scans from inflating projected footfall of impulse micro-catchment businesses
  const wideRadiusImpulseFactor = isWideImpulseScan ? 0.9 : 1.0;

  // Higher price tier naturally has lower daily transaction count than mass-market
  const tierVolumeScale =
    result.targetPriceTier === 'ekonomis' ? 1.15 : result.targetPriceTier === 'premium' ? 0.68 : 1.0;

  const locationDemandIndex = Number(
    Math.max(
      0.48,
      Math.min(
        1.25,
        feasibilityFactor *
          (1 - cannibalizationDragPct / 150) *
          demandValidationBoost *
          profile.seasonalityFactor *
          churnDragFactor *
          wideRadiusImpulseFactor
      )
    ).toFixed(2)
  );

  const modelOrders = Math.max(2, Math.round(profile.baseDailyOrders * tierVolumeScale * locationDemandIndex));
  const demand = Math.max(0, Math.floor(inputs.dailyOrders ?? modelOrders));
  const capacity = Math.max(0, Math.floor(inputs.capacity ?? Infinity));
  const realisticDailyOrders = Math.min(demand, capacity);
  const conservativeDailyOrders = Math.min(Math.floor(demand * 0.8), capacity);
  const optimisticDailyOrders = Math.min(Math.ceil(demand * 1.2), capacity);
  const stress = (orders: number, hpp = cogsPct, monthlyRent = rent) =>
    Math.floor(orders * opDays * aov * (10000 - Math.round(hpp * 100)) / 10000) - monthlyRent - payroll - utilities;
  const sensitivity = [
    { label: 'Permintaan turun 20%', profit: stress(conservativeDailyOrders) },
    { label: 'HPP naik 5 poin (maks. 92%)', profit: stress(realisticDailyOrders, Math.min(92, cogsPct + 5)) },
    { label: 'Sewa naik 10%', profit: stress(realisticDailyOrders, cogsPct, Math.round(rent * 1.1)) },
    { label: 'Kapasitas turun 20% dari batas atau volume dasar', profit: stress(Math.min(demand, Math.floor((inputs.capacity ?? demand) * 0.8))) },
  ];

  const buildScenario = (
    id: FinancialScenario['id'],
    label: string,
    subtitle: string,
    dailyOrders: number
  ): FinancialScenario => {
    const monthlyOrders = dailyOrders * opDays;
    const monthlyRevenueIdr = monthlyOrders * aov;
    const monthlyGrossProfitIdr = Math.floor(monthlyOrders * marginUnits / 10_000);
    const monthlyNetProfitIdr = monthlyGrossProfitIdr - totalMonthlyFixedCostIdr;
    const netMarginPct =
      monthlyRevenueIdr > 0 ? Number(((monthlyNetProfitIdr / monthlyRevenueIdr) * 100).toFixed(1)) : 0;
    const paybackMonths =
      monthlyNetProfitIdr > 0 && capex > 0
        ? Number((capex / monthlyNetProfitIdr).toFixed(1))
        : null;
    const rentToRevenuePct =
      monthlyRevenueIdr > 0 ? Number(((rent / monthlyRevenueIdr) * 100).toFixed(1)) : 100;

    return {
      id,
      label,
      subtitle,
      estimatedDailyOrders: dailyOrders,
      monthlyRevenueIdr,
      monthlyGrossProfitIdr,
      monthlyNetProfitIdr,
      netMarginPct,
      paybackMonths,
      rentToRevenuePct,
    };
  };

  const scenarios: FinancialScenario[] = [
    buildScenario(
      'konservatif',
      'Pesimistis',
      'Permintaan turun 20%',
      conservativeDailyOrders
    ),
    buildScenario(
      'realistis',
      'Moderat',
      inputs.dailyOrders == null ? 'Asumsi model lokasi' : 'Input transaksi manual',
      realisticDailyOrders
    ),
    buildScenario(
      'optimis',
      'Optimistis',
      'Permintaan naik 20%',
      optimisticDailyOrders
    ),
  ];

  const realistic = scenarios[1];
  const rentHealthStatus: FinancialSimulationResult['rentHealthStatus'] =
    realistic.rentToRevenuePct <= 9
      ? 'Sangat Sehat'
      : realistic.rentToRevenuePct <= 12
        ? 'Sehat'
        : realistic.rentToRevenuePct <= 18
          ? 'Berat'
          : 'Bahaya';

  // Recommended safe max monthly rent = 12% of realistic monthly revenue
  const maxSafeMonthlyRentIdr = Math.max(0, Math.min(Math.floor(realistic.monthlyRevenueIdr * 0.12),
    realistic.monthlyGrossProfitIdr - payroll - utilities));

  let financialVerdict: FinancialSimulationResult['financialVerdict'];
  if (
    realistic.monthlyNetProfitIdr > 0 &&
    realistic.netMarginPct >= 14 &&
    (realistic.paybackMonths === null || realistic.paybackMonths <= 18) &&
    rent <= maxSafeMonthlyRentIdr
  ) {
    financialVerdict = 'LAYAK FINANSIAL';
  } else if (realistic.monthlyNetProfitIdr > 0) {
    financialVerdict = 'MARGIN TIPIS — NEGO SEWA';
  } else {
    financialVerdict = 'BERISIKO — BEBAN TETAP TERLALU TINGGI';
  }

  const advisoryNotes: string[] = [];
  if (capacity < bepDailyOrders) advisoryNotes.push('Kapasitas harian di bawah BEP. Periksa biaya, harga atau kapasitas.');
  if (!realistic.monthlyRevenueIdr) {
    advisoryNotes.push('Omzet nol. Rasio sewa tidak dapat dihitung.');
  } else if (realistic.monthlyGrossProfitIdr <= payroll + utilities) {
    advisoryNotes.push('Laba kotor belum melebihi gaji dan utilitas. Menurunkan sewa saja belum cukup untuk menghasilkan laba.');
  } else if (rent > maxSafeMonthlyRentIdr) {
    advisoryNotes.push(
      `Biaya sewa saat ini (${realistic.rentToRevenuePct}% dari estimasi omzet) melewati batas simulasi (12% omzet atau sisa laba kotor setelah gaji dan utilitas). Negosiasikan sewa ke kisaran ≤ Rp${(
        maxSafeMonthlyRentIdr / 1_000_000
      ).toFixed(1)} jt/bulan atau geser ke ruko sekunder.`
    );
  } else {
    advisoryNotes.push(
      `Rasio sewa terhadap omzet berada di ${realistic.rentToRevenuePct}% (${rentHealthStatus}), sesuai batas simulasi. Periksa dampak penurunan permintaan di tabel sensitivitas.`
    );
  }

  if (realistic.estimatedDailyOrders < bepDailyOrders) {
    const gap = Math.ceil(bepDailyOrders - realistic.estimatedDailyOrders);
    advisoryNotes.push(
      `Waspada arus kas: skenario moderat (${realistic.estimatedDailyOrders} transaksi/hari) masih kurang ${gap} transaksi/hari dari titik impas BEP (${bepDailyOrders}/hari). Turunkan beban tetap atau naikkan rata-rata nilai struk (bundling/upsell).`
    );
  } else if (realistic.estimatedDailyOrders > 0) {
    const bufferPct = Math.round(
      ((realistic.estimatedDailyOrders - bepDailyOrders) / realistic.estimatedDailyOrders) * 100
    );
    advisoryNotes.push(
      `Margin keamanan trafik (Safety Margin): estimasi ${realistic.estimatedDailyOrders} transaksi/hari berada ${bufferPct}% di atas titik impas BEP (${bepDailyOrders} transaksi/hari).`
    );
  }

  if (result.cannibalizationIndex >= 60) {
    advisoryNotes.push(
      `Karena indeks kanibalisasi lokasi ini tinggi (${result.cannibalizationIndex}/100), siapkan dana cadangan operasional minimal 3–4 bulan biaya tetap (Rp${(
        (totalMonthlyFixedCostIdr * 3) /
        1_000_000
      ).toFixed(1)} jt) untuk melewati fase perebutan pelanggan awal.`
    );
  } else if (realistic.paybackMonths !== null && realistic.paybackMonths <= 12) {
    advisoryNotes.push(
      `Estimasi balik modal investasi (Payback Period) sekitar ${realistic.paybackMonths} bulan pada skenario moderat — tergolong cepat untuk standar UMKM ritel.`
    );
  }

  const isConservativeCalibrated =
    profile.seasonalityFactor < 0.92 || isWideImpulseScan || churnDragFactor < 1.0;
  let calibrationNote: string | undefined;
  if (inputs.dailyOrders != null) {
    advisoryNotes.unshift("Volume manual menggantikan asumsi permintaan dari skor lokasi.");
  } else if (isWideImpulseScan) {
    calibrationNote = `Kalibrasi Konservatif Radius Mikro: ${categoryCfg.shortLabel} adalah bisnis impulsif dengan jangkauan efektif ≤${(
      categoryCfg.microCatchmentRadiusMeters / 1000
    )
      .toFixed(1)
      .replace('.', ',')} km. Asumsi transaksi diturunkan secara konservatif (termasuk faktor musim hujan & pasca-hype) agar tidak terdistorsi oleh luas radius ${(
      result.location.radiusMeters / 1000
    )
      .toFixed(1)
      .replace('.', ',')} km.`;
    advisoryNotes.unshift(calibrationNote);
  } else if (profile.seasonalityFactor < 0.92) {
    calibrationNote = `Kalibrasi Konservatif Bisnis Impulsif: estimasi transaksi harian sudah memasukkan faktor penurunan musim hujan, biaya kemasan/listrik mesin pendingin, dan normalisasi pasca-hype (${Math.round(
      (1 - profile.seasonalityFactor) * 100
    )}% koreksi musiman).`;
    advisoryNotes.push(calibrationNote);
  }

  return {
    projected: true as const,
    sensitivity, demand, modelOrders,
    ...breakEven,
    maxSafeMonthlyRentIdr,
    locationDemandIndex,
    cannibalizationDragPct,
    financialVerdict,
    rentHealthStatus,
    isConservativeCalibrated,
    calibrationNote,
    scenarios,
    advisoryNotes,
  };
}
