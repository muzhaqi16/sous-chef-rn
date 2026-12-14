import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

/**
 * The push a person tapped, the ONLY notification state outside the Apollo
 * cache. NOT persisted: a stale entry would mark the wrong notification read.
 */
interface NotificationStoreState {
  /**
   * A notification opened from its push, waiting to be marked read: a tap can
   * land before the signed-in app is there to write it.
   */
  openedFromPush: string | null;

  noteOpenedFromPush: (notificationId: string | null) => void;
  resetNotifications: () => void;
}

const initialState: Pick<NotificationStoreState, 'openedFromPush'> = {
  openedFromPush: null,
};

export const useNotificationStore = create<NotificationStoreState>()(
  immer(set => ({
    ...initialState,

    noteOpenedFromPush: notificationId =>
      set(state => {
        state.openedFromPush = notificationId;
      }),

    resetNotifications: () => set(() => ({ ...initialState })),
  })),
);

/** The notification opened from its push and not yet marked read. */
export const useOpenedFromPush = () =>
  useNotificationStore(state => state.openedFromPush);

// A sign-out must empty this, and the root store's `SESSION_SCOPED_STATE` no
// longer reaches it. Registered at module init — which is exactly when the
// store first becomes capable of holding anything.
registerSessionScopedStore('notifications', () =>
  useNotificationStore.getState().resetNotifications(),
);
