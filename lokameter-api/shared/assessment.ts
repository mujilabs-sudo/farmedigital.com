import type { AssessmentResult, DataQuality, ScanStatus } from './types.ts';

export function ringLimits(radius: number) {
  return { r1: Math.round(radius * 0.25), r2: Math.round(radius * 0.6) };
}

export function assessEvidence(status: ScanStatus | undefined, active: number, demand: boolean): DataQuality {
  if (status === 'failed') return { status, reason: 'Pemindaian gagal. Coba ulang atau ganti sumber data.' };
  if (status === 'partial') return { status, reason: 'Sebagian pencarian tidak berhasil atau cakupan sumber terbatas. Ulangi pemindaian sebelum mengambil keputusan.' };
  if (!active) return { status: 'empty', reason: 'Tidak ditemukan pesaing aktif yang sesuai dalam radius. Periksa filter dan verifikasi permintaan di lapangan.' };
  if (!demand) return { status: 'limited', reason: 'Belum ada ulasan atau titik trafik ideal dalam radius untuk menilai permintaan.' };
  return { status: 'ready', reason: 'Ada pesaing aktif dan indikasi permintaan. Hasil merupakan estimasi dari tempat yang teramati.' };
}

export function canScore(r: AssessmentResult): r is AssessmentResult & {
  feasibilityScore: number;
  cannibalizationIndex: number;
  estimatedNewEntrantSharePct: number;
  saturationRatio: number;
} {
  return r.quality?.status === 'ready' && r.competitors.length > 0 &&
    r.saturationRatio != null && r.feasibilityScore != null && r.cannibalizationIndex != null && r.estimatedNewEntrantSharePct != null;
}

export const qualityLabels: Record<DataQuality['status'], string> = {
  ready: 'Dapat dinilai',
  failed: 'Pemindaian gagal',
  partial: 'Cakupan parsial',
  empty: 'Tidak ada kecocokan',
  limited: 'Bukti permintaan terbatas',
};
