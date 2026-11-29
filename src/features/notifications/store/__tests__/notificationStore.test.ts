/**
 * The notification store holds the push a person tapped and nothing else: the
 * feed itself — writes, counts, category selectors — lives in
 * `notificationCacheWrites.ts` against the Apollo cache.
 */
import { useNotificationStore } from '../notificationStore';

describe('notificationStore', () => {
  beforeEach(() => useNotificationStore.getState().resetNotifications());

  it('holds the notification a push opened until it is marked read', () => {
    useNotificationStore.getState().noteOpenedFromPush('notif-1');
    expect(useNotificationStore.getState().openedFromPush).toBe('notif-1');

    useNotificationStore.getState().noteOpenedFromPush(null);
    expect(useNotificationStore.getState().openedFromPush).toBeNull();
  });

  it('forgets it on a reset', () => {
    useNotificationStore.getState().noteOpenedFromPush('notif-1');

    useNotificationStore.getState().resetNotifications();

    expect(useNotificationStore.getState().openedFromPush).toBeNull();
  });
});
