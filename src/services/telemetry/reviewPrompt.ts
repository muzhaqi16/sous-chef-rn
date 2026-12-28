import { requirePlatform } from '#platform/install';
import {
  CALM_AFTER_TROUBLE_MS,
  isDueForReview,
  QUIET_MS,
} from '#domain/reviewPrompt';
import { isDayApart } from '#domain/pantryCheck';
import { lastTroubleAt, whenToastsQuiet } from '#services/toastService';
import { pantryCheckShownAt } from '#store/accessors';
import {
  recordActiveDay,
  recordReviewRequest,
  reviewPacing,
} from '#store/reviewPromptAccessors';
import { currentViewer } from '#store/sessionAccessors';
import { todayKey } from '#utils/dateUtils';

/** Whether the person may be asked now: due, in front, untroubled and not just asked something else. */
function mayAskNow(now: number): boolean {
  const viewer = currentViewer();
  if (!viewer?.isOnboarded) return false;
  if (requirePlatform('appLifecycle').current() !== 'active') return false;
  const trouble = lastTroubleAt();
  if (trouble !== null && now - trouble < CALM_AFTER_TROUBLE_MS) return false;
  if (!isDayApart(pantryCheckShownAt(viewer.id), now)) return false;
  return isDueForReview(reviewPacing(), {
    now,
    version: requirePlatform('platformInfo').appVersion,
  });
}

let waiting: (() => void) | null = null;

/**
 * Called right after a success the user just saw (a receipt checked in, a trip
 * moved to the pantry, a recipe cooked), never after a failure. The OS's rating
 * prompt is asked for once that success's toasts have gone, and only when the
 * device is due and the person has seen no trouble lately; the request is
 * recorded.
 */
export function askForReviewAfterSuccess(): void {
  if (waiting || !mayAskNow(Date.now())) return;
  waiting = whenToastsQuiet(QUIET_MS, () => {
    waiting = null;
    const now = Date.now();
    if (!mayAskNow(now)) return;
    recordReviewRequest(now, requirePlatform('platformInfo').appVersion);
    requirePlatform('reviewPrompt').request();
  });
}

/** Counts each day the app comes to the foreground; returns the unsubscribe. */
export function startCountingDaysOfUse(): () => void {
  return requirePlatform('appLifecycle').subscribe(state => {
    if (state === 'active') recordActiveDay(todayKey());
  });
}
