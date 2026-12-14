import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { zustandStorage } from '#store/deviceStorage';
import { hydrateWhenStarted, persistStore } from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

interface StorePickerState {
  /** The zip the store picker last listed stores near; null until one. */
  lastZip: string | null;
  setLastZip: (zip: string) => void;
}

export const useStorePickerStore = create<StorePickerState>()(
  persistStore(
    set => ({
      lastZip: null,
      setLastZip: zip => set({ lastZip: zip }),
    }),
    {
      name: 'sous-chef-store-picker',
      storage: createJSONStorage(() => zustandStorage),
      skipHydration: true,
      version: 1,
      partialize: state => ({ lastZip: state.lastZip }),
    },
  ),
);

hydrateWhenStarted(useStorePickerStore);

// Where one person shops says where they live: the next person starts blank.
registerSessionScopedStore('storePicker', () =>
  useStorePickerStore.setState({ lastZip: null }),
);

/** The zip the picker last listed stores near, and the action that keeps one. */
export const useLastZip = () =>
  useStorePickerStore(
    useShallow(state => ({
      lastZip: state.lastZip,
      setLastZip: state.setLastZip,
    })),
  );
