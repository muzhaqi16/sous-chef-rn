import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted, persistStore } from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

/**
 * An item a search answer carried: a typed search answers suggestions, a
 * semantic one whole items, and each is read back as what it was answered as.
 */
export interface SeenItem {
  readonly id: string;
  readonly as: 'suggestion' | 'item';
}

/** As many as the item pickers could offer offline; persisted state stays small. */
const MOST_SEEN = 150;

interface SeenItemsState {
  /** Most recently seen first. */
  seen: readonly SeenItem[];
  noteSeen: (items: readonly SeenItem[]) => void;
}

const SEEN_ITEMS_KEY = 'sous-chef-seen-items';

export const useSeenItemsStore = create<SeenItemsState>()(
  persistStore(
    set => ({
      seen: [],
      noteSeen: items =>
        set(({ seen }) => {
          const noted = new Set(items.map(item => item.id));
          return {
            seen: [...items, ...seen.filter(item => !noted.has(item.id))].slice(
              0,
              MOST_SEEN,
            ),
          };
        }),
    }),
    {
      name: SEEN_ITEMS_KEY,
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 1,
      partialize: state => ({ seen: state.seen }),
    },
  ),
);

hydrateWhenStarted(useSeenItemsStore);

// What one person searched for is not the next person's to be offered.
registerSessionScopedStore('seenItems', () =>
  useSeenItemsStore.setState({ seen: [] }),
);

/** The items search answers carried, most recently seen first. */
export const useSeenItems = (): readonly SeenItem[] =>
  useSeenItemsStore(state => state.seen);

/** Notes the items an answer carried as the most recently seen. */
export const useNoteSeenItems = () =>
  useSeenItemsStore(state => state.noteSeen);
