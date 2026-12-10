import type { DraftMenuItem } from '../models.ts';

export const CONFIDENCE_THRESHOLD = 0.85;

/**
 * Decides how much review a draft needs. Approval by a human reviewer is
 * ALWAYS required to publish; this only flags drafts that need a full
 * line-by-line check (first N menus, low confidence, missing prices).
 */
export function assessDraft(items: DraftMenuItem[], approvedMenusSoFar: number, fullReviewFirstN: number) {
  const confidences = items.flatMap((i) => [
    i.name.confidence, i.price.confidence,
    ...(i.allergens ? [i.allergens.confidence] : []),
    ...(i.modifiers ?? []).flatMap((m) => [m.name.confidence, m.priceDelta.confidence]),
  ]);
  const overallConfidence = confidences.length ? Math.min(...confidences) : 0;
  const reasons: string[] = [];
  if (approvedMenusSoFar < fullReviewFirstN) reasons.push(`Within the first ${fullReviewFirstN} menus: full review required`);
  if (items.length === 0) reasons.push('No items extracted');
  if (overallConfidence < CONFIDENCE_THRESHOLD) reasons.push(`Some fields below ${CONFIDENCE_THRESHOLD} confidence`);
  if (items.some((i) => i.price.value === null)) reasons.push('Some prices unreadable');
  if (items.some((i) => i.allergens)) reasons.push('Allergens detected: must be confirmed with the merchant');
  return { overallConfidence, requiresHumanReview: reasons.length > 0, reviewReasons: reasons };
}
