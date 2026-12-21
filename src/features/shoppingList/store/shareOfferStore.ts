import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted, persistStore } from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

interface ShareOfferState {
  /** The lists this account was offered to share, by id. */
  offeredListIds: readonly string[];
  noteOffered: (listId: string) => void;
}

const useShareOfferStore = create<ShareOfferState>()(
  persistStore(
    set => ({
      offeredListIds: [],
      noteOffered: listId =>
        set(({ offeredListIds }) =>
          offeredListIds.includes(listId)
            ? {}
            : { offeredListIds: [...offeredListIds, listId] },
        ),
    }),
    {
      name: 'sous-chef-list-share-offers',
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 1,
      partialize: state => ({ offeredListIds: state.offeredListIds }),
    },
  ),
);

hydrateWhenStarted(useShareOfferStore);

// The next person on the phone is offered their own lists.
registerSessionScopedStore('listShareOffers', () =>
  useShareOfferStore.setState({ offeredListIds: [] }),
);

/** Whether this account was offered to share the list, live. */
export const useWasShareOffered = (listId: string | undefined): boolean =>
  useShareOfferStore(
    state => !!listId && state.offeredListIds.includes(listId),
  );

/** Whether this account was offered to share the list, as it is now. */
export const wasShareOffered = (listId: string): boolean =>
  useShareOfferStore.getState().offeredListIds.includes(listId);

/** Notes that the list was offered, so it is not offered again. */
export const noteShareOffered = (listId: string): void =>
  useShareOfferStore.getState().noteOffered(listId);
