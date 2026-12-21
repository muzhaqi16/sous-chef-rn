import { useSyncExternalStore } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { RefreshOutcome } from '#utils/refreshOutcome';

/**
 * Whether what the feed has not read has failed rather than is on its way:
 * its reads are refused, or fail pass after pass. A reader waiting on the
 * feed stops waiting, so its screen offers a retry (`readFeedAgain`).
 */
export function useFeedStalled(): boolean {
  return useSyncExternalStore(feedEngine.watchStalled, feedEngine.isStalled);
}

/**
 * Asks the feed again for what changed and what the device does not hold, as a
 * pull or a failed read's retry does; settles once it has read, or could not.
 */
export const readFeedAgain = (): Promise<RefreshOutcome> => feedEngine.retry();

/**
 * Whether a held read is still on its way: the device doesn't hold it, it is
 * not known gone, and neither the API being out of reach nor a stalled feed
 * has ended the wait. A guard on the read's subject stays with its caller.
 */
export function heldReadLoading({
  held,
  notFound = false,
  offline,
  stalled,
}: {
  held: boolean;
  notFound?: boolean;
  offline: boolean;
  stalled: boolean;
}): boolean {
  return !held && !notFound && !offline && !stalled;
}
