import type { AssessmentResult, ReviewChoice } from './types.ts';
import { canScore } from './assessment.ts';
import { recalculate } from './reviewCandidates.ts';
import { samePlace } from './mapsLink.ts';
import { settings } from './validation.ts';

function snapshot(r: AssessmentResult) {
  const active: string[] = [], seen: string[] = [];
  for (const c of r.review?.candidates ?? []) {
    if (c.raw.manualMapsLink) continue;
    seen.push(c.raw.id);
    if (!c.raw.isPermanentlyClosed && c.distance <= r.location.radiusMeters && c.automatic !== 'exclude') active.push(c.raw.id);
  }
  return { at: r.provenance.scrapedAtIso, active, seen };
}

export function combineScans(old: AssessmentResult, fresh: AssessmentResult): AssessmentResult {
  const previous = old.samples ?? [snapshot(old)];
  const time = Date.parse(fresh.provenance.scrapedAtIso);
  if (!old.review || !fresh.review || !canScore(old) || !canScore(fresh)
    || old.provenance.scanStatus !== 'success' || fresh.provenance.scanStatus !== 'success'
    || old.modelVersion !== '3.0' || settings(old) !== settings(fresh)
    || old.location.lat !== fresh.location.lat || old.location.lng !== fresh.location.lng
    || previous.length >= 3 || !(time > Date.parse(old.provenance.scrapedAtIso) && time - Date.parse(previous[0].at) <= 86400000)) return fresh;
  const samples = [...previous, snapshot(fresh)];
  const choices = new Map<string, ReviewChoice>();
  const candidates = new Map(old.review.candidates.map(c => [c.raw.id, c]));
  for (const c of candidates.values()) if (c.choice) choices.set(c.raw.id, c.choice);
  // Latest observation wins even if a place moved outside the radius or closed.
  for (const c of fresh.review.candidates) {
    for (const prev of candidates.values()) {
      if (prev.raw.manualMapsLink && samePlace(prev.raw, c.raw)) {
        choices.delete(prev.raw.id);
        candidates.delete(prev.raw.id);
      }
    }
    candidates.set(c.raw.id, c);
  }
  return recalculate({ ...fresh, samples, referenceNames: old.referenceNames, financialInputs: old.financialInputs,
    provenance: { ...fresh.provenance, totalRawFound: [...candidates.values()].filter(c => !c.raw.manualMapsLink).length },
    review: { ...fresh.review, candidates: [...candidates.values()], originalNotes: [...fresh.review.originalNotes,
      'Gabungan ' + samples.length + ' pemindaian. Rincian kueri dan fasilitas berasal dari pemindaian terakhir.'] } }, choices);
}

