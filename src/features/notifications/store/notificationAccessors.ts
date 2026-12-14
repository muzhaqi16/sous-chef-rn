import { useNotificationStore } from './notificationStore';

// The push a person opened OUTSIDE React, by name. Each reads when called.

/** The person opened this notification from its push: it is marked read once the signed-in app is there. */
export const noteOpenedFromPush = (notificationId: string): void => {
  useNotificationStore.getState().noteOpenedFromPush(notificationId);
};

/** The opened push is being marked read: nothing waits on it any more. */
export const clearOpenedFromPush = (): void => {
  useNotificationStore.getState().noteOpenedFromPush(null);
};
