/**
 * Keeps the OS app-icon badge on the unread count: the server sets it on push
 * delivery but cannot clear it when the person reads in the app. The count is
 * null until the account's notifications are held, so a cold start leaves the
 * server's badge alone until it can say better.
 */

import notifee from 'react-native-notify-kit';
import {
  UNREAD_COUNT_TABLES,
  unreadNotificationCount,
} from '#features/notifications/hooks/useUnreadNotificationCount';
import { heldReplica, subscribeToReplica } from '#replica/heldReplica';
import { logger } from '#utils/environment';

const applyBadgeCount = (count: number): void => {
  notifee.setBadgeCount(Math.max(0, count)).catch(error => {
    logger.error('setBadgeCount failed:', error);
  });
};

export const setupBadgeSync = (): (() => void) => {
  let lastApplied: number | null = null;
  let stopWatching = (): void => undefined;

  const readAndApply = (): void => {
    const store = heldReplica();
    const count = store ? unreadNotificationCount(store) : null;
    // Unheld before anything is applied is "not read yet"; unheld AFTER is a
    // session end, and the badge comes off the icon.
    const next = count ?? (lastApplied === null ? null : 0);
    if (next === null || next === lastApplied) return;
    lastApplied = next;
    applyBadgeCount(next);
  };

  const follow = (): void => {
    stopWatching();
    const store = heldReplica();
    stopWatching = store
      ? store.watch(UNREAD_COUNT_TABLES, readAndApply)
      : () => undefined;
    readAndApply();
  };

  const stopFollowing = subscribeToReplica(follow);
  follow();

  return () => {
    stopFollowing();
    stopWatching();
  };
};
