/** Distinct days of use before the first request. */
export const DAYS_BEFORE_ASKING = 3;
/** Days between requests, whatever the OS did with the last one. */
export const DAYS_BETWEEN_REQUESTS = 120;
/** Quiet after the last toast before asking, so its Undo is never covered. */
export const QUIET_MS = 4_000;
/** No request this soon after a failure the person saw. */
export const CALM_AFTER_TROUBLE_MS = 30 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How this device has been asked for a rating so far. */
export interface ReviewPacing {
  activeDays: readonly string[];
  lastRequestedAt: number | null;
  lastRequestedVersion: string | null;
}

/** Whether a success now may ask for a rating. */
export function isDueForReview(
  pacing: ReviewPacing,
  { now, version }: { now: number; version: string },
): boolean {
  if (pacing.activeDays.length < DAYS_BEFORE_ASKING) return false;
  if (pacing.lastRequestedVersion === version) return false;
  return (
    pacing.lastRequestedAt === null ||
    now - pacing.lastRequestedAt >= DAYS_BETWEEN_REQUESTS * DAY_MS
  );
}
