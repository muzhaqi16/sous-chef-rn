import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted } from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

interface StockCheckEntryState {
  /** The stacks the check held when its entry was put away with Not now. */
  putAway: string[];
  putAwayNow: (stackIds: string[]) => void;
}

export const useStockCheckEntryStore = create<StockCheckEntryState>()(
  persist(
    set => ({
      putAway: [],
      putAwayNow: stackIds => set({ putAway: stackIds }),
    }),
    {
      name: 'sous-chef-stock-check-entry',
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 1,
      partialize: state => ({ putAway: state.putAway }),
    },
  ),
);

hydrateWhenStarted(useStockCheckEntryStore);

// What one person put away is theirs: the next person sees the check.
registerSessionScopedStore('stockCheckEntry', () =>
  useStockCheckEntryStore.setState({ putAway: [] }),
);
