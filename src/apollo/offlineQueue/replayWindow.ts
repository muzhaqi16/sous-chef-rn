import { offlineLimitsIn } from '#entities/offlineLimits/offlineLimitsData';
import { heldReplica } from '#replica/heldReplica';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * This build's own limit: a longer window from the server never extends it. The
 * API prunes its dedup records past its window, when a replay applies again.
 */
const MAX_REPLAY_WINDOW_MS = 90 * DAY_MS;

/**
 * How long a queued write stays safe to send, past which it can apply twice:
 * the server's window from the reference data held, else the build's limit.
 */
export const replayWindowMs = (): number => {
  const limits = offlineLimitsIn(heldReplica());
  return limits
    ? Math.min(limits.replayWindowDays * DAY_MS, MAX_REPLAY_WINDOW_MS)
    : MAX_REPLAY_WINDOW_MS;
};
