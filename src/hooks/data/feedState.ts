import { useSyncExternalStore } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';

/**
 * Whether what the feed has not read has failed rather than is on its way:
 * its reads are refused, or fail pass after pass. A reader waiting on the
 * feed stops waiting, so its screen offers a retry (`feedEngine.retry`).
 */
export function useFeedStalled(): boolean {
  return useSyncExternalStore(feedEngine.watchStalled, feedEngine.isStalled);
}
