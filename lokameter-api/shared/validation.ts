import type { AssessmentResult } from './types.ts';
import { canScore } from './assessment.ts';
import { normalizeListing } from './productSimilarity.ts';


export function settings(r: AssessmentResult) {
  const p = r.provenance;
  return JSON.stringify([r.modelVersion, r.businessCategoryId, (p.originalKeyword ?? '').trim().toLowerCase(),
    p.includeSimilarProducts, r.location.radiusMeters, r.targetPriceTier, p.primarySource, p.requestedMode,
    p.usedFallback, p.scanStatus, r.review?.anchorUnavailable]);
}

export function comparable(results: AssessmentResult[]) {
  return results.every(r => canScore(r) && r.modelVersion === '3.0' && r.provenance.scanStatus === 'success'
    && settings(r) === settings(results[0]) && (r.samples?.length ?? 1) === (results[0].samples?.length ?? 1)
    && !r.provenance.manualChanges);
}

export function stability(r: AssessmentResult) {
  const scores: number[] = [];
  const samples = r.samples ?? [];
  for (const [i, a] of samples.entries()) {
    const ids = new Set(a.active);
    for (const b of samples.slice(0, i)) {
      const union = new Set([...ids, ...b.active]);
      if (union.size) scores.push(b.active.filter(id => ids.has(id)).length / union.size);
    }
  }
  scores.sort((a,b) => a-b);
  return scores.length ? Number((scores[Math.floor(scores.length / 2)] * 100).toFixed(1)) : null;
}

export function referenceCoverage(r: AssessmentResult) {
  const names = new Map((r.referenceNames ?? '').split(/\r?\n/).map(n => [normalizeListing(n), n.trim()]));
  names.delete('');
  const found = new Set(r.competitors.map(c => normalizeListing(c.name)));
  const missing = [...names].filter(([key]) => !found.has(key)).map(([, name]) => name);
  return { total: names.size, matches: names.size - missing.length, missing };
}
