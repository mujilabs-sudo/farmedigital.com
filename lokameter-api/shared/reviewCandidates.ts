import { runLocationAssessment, type ScoringInput } from '../server/scoringEngine.ts';
import { haversineMeters } from '../server/geo.ts';
import { getCategoryById } from './categories.ts';
import { classifyProductSimilarity } from './productSimilarity.ts';
import type { AssessmentResult, ReviewCandidate, ReviewChoice, RawCompetitor } from './types.ts';

export function assessWithReview(input: ScoringInput, choices = new Map<string, ReviewChoice>()): AssessmentResult {
  const includeSimilar = input.includeSimilarProducts !== false;
  const candidates: ReviewCandidate[] = [];
  const accepted: RawCompetitor[] = [];
  for (const raw of input.rawCompetitors) {
    const sim = classifyProductSimilarity(raw, input.businessCategory, input.customKeyword);
    const distance = haversineMeters(input.lat, input.lng, raw.lat, raw.lng);
    const strict = !includeSimilar && sim.similarityType === 'serupa' && sim.similarityWeight > 0;
    const automatic = raw.manualMapsLink || sim.isIrrelevant || strict ? 'exclude' : sim.similarityType;
    const choice = !raw.isPermanentlyClosed && distance <= input.radiusMeters ? choices.get(raw.id) : undefined;
    const reason = raw.manualMapsLink ? 'Tautan Maps manual · belum diverifikasi oleh sumber' : strict ? 'Mode ketat · ' + sim.similarityLabel : sim.similarityLabel;
    candidates.push({ raw, distance, automatic, reason, choice });
    if ((choice ?? automatic) === 'exclude') continue;
    const weight = choice === 'langsung' ? 1 : choice === 'serupa' ? 0.7 : sim.similarityWeight;
    accepted.push({ ...raw, similarityHint: {
      similarityType: weight === 1 ? 'langsung' : 'serupa',
      similarityWeight: weight, similarityScorePct: Math.round(weight * 100),
      similarityLabel: raw.manualMapsLink ? 'Tautan Maps manual · ' + choice : choice ? 'Koreksi manual · ' + choice : reason,
    } });
  }

  // The original strict filter is applied above. Explicit overrides also apply to shifted pins.
  const result = runLocationAssessment({ ...input, rawCompetitors: accepted, includeSimilarProducts: true });
  result.review = { candidates, originalNotes: input.provenance.notes, anchorUnavailable: !!input.anchorFetchUnavailable };
  result.provenance.rawWithinRadius = candidates.filter(c => !c.raw.manualMapsLink && c.distance <= input.radiusMeters).length;
  result.provenance.includeSimilarProducts = includeSimilar;
  result.provenance.manualChanges = candidates.filter(c => c.choice).length;
  return result;
}

export function recalculate(result: AssessmentResult, choices: Map<string, ReviewChoice>) {
  if (!result.review) throw new Error('Pindai ulang untuk mendapatkan daftar kandidat.');
  const contacts = new Map(result.competitors.map(c => [c.id, c]));
  const { location, provenance } = result;
  const next = assessWithReview({
    businessCategory: getCategoryById(result.businessCategoryId),
    customKeyword: provenance.originalKeyword, includeSimilarProducts: provenance.includeSimilarProducts,
    locationQuery: location.query, locationDisplayName: location.displayName,
    lat: location.lat, lng: location.lng, radiusMeters: location.radiusMeters,
    targetPriceTier: result.targetPriceTier, monthlyRentBudgetIdr: result.monthlyRentBudgetIdr,
    anchors: result.anchors, anchorFetchUnavailable: result.review.anchorUnavailable,
    provenance: { ...provenance, notes: result.review.originalNotes },
    rawCompetitors: result.review.candidates.filter(c => !c.raw.manualMapsLink || choices.has(c.raw.id)).map(({ raw }) => {
      const c = contacts.get(raw.id);
      if (!c?.contactEnriched) return raw;
      return { ...raw, phone: c.phone, whatsappUrl: c.whatsappUrl, email: c.email,
        website: c.website, instagramUrl: c.instagramUrl, contactEnriched: true };
    }),
  }, choices);
  return { ...next, financialInputs: result.financialInputs, samples: result.samples, referenceNames: result.referenceNames };
}
