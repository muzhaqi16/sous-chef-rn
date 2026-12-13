import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted, persistStore } from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

interface StockCheckEntryState {
  /** The household's day the entry was last put away, a `LocalDate` key. */
  putAwayOn: string | null;
  putAwayFor: (day: string) => void;
}

export const useStockCheckEntryStore = create<StockCheckEntryState>()(
  persistStore(
    set => ({
      putAwayOn: null,
      putAwayFor: day => set({ putAwayOn: day }),
    }),
    {
      name: 'sous-chef-stock-check-entry',
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 2,
      migrate: () => ({ putAwayOn: null }),
      partialize: state => ({ putAwayOn: state.putAwayOn }),
    },
  ),
);

hydrateWhenStarted(useStockCheckEntryStore);

/** The household's day the stock check was last put away; null if never. */
export const useStockCheckPutAwayOn = () =>
  useStockCheckEntryStore(state => state.putAwayOn);

/** Puts the stock check away for the rest of the given day. */
export const usePutStockCheckAway = () =>
  useStockCheckEntryStore(state => state.putAwayFor);

// What one person put away is theirs: the next person sees the check.
registerSessionScopedStore('stockCheckEntry', () =>
  useStockCheckEntryStore.setState({ putAwayOn: null }),
);
