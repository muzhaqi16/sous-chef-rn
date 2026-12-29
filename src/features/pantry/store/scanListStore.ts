import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import { zustandStorage } from '#store/deviceStorage';
import {
  hydrateWhenStarted,
  persistStore,
  storeLoaded,
} from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';
import {
  EMPTY_SCAN_LIST,
  type ScanList,
} from '#features/pantry/domain/scanList';

interface ScanListState {
  /** By the pantry its packages are for. */
  lists: Readonly<Partial<Record<string, ScanList>>>;
}

/**
 * One unsaved list for each pantry, kept until it is saved, discarded or the
 * session ends. It holds ids and what the person chose, never a product's facts.
 */
export const useScanListStore = create<ScanListState>()(
  persistStore((): ScanListState => ({ lists: {} }), {
    name: 'sous-chef-scan-lists',
    storage: createJSONStorage(() => zustandStorage),
    skipHydration: true,
    version: 1,
  }),
);

hydrateWhenStarted(useScanListStore);

registerSessionScopedStore('scanLists', () =>
  useScanListStore.setState({ lists: {} }),
);

/** The list of a pantry, live; empty with none. */
export const usePantryScanList = (pantryId: string | undefined): ScanList =>
  useScanListStore(state => (pantryId ? state.lists[pantryId] : undefined)) ??
  EMPTY_SCAN_LIST;

/** The list as it stands now, for a handler. */
export const scanListNow = (pantryId: string): ScanList =>
  useScanListStore.getState().lists[pantryId] ?? EMPTY_SCAN_LIST;

/** Changes a pantry's list; one left with no rows is gone, its place with it. */
export function changeScanList(
  pantryId: string,
  change: (list: ScanList) => ScanList,
): void {
  const write = () =>
    useScanListStore.setState(({ lists }) => {
      const { [pantryId]: list = EMPTY_SCAN_LIST, ...others } = lists;
      const next = change(list);
      return {
        lists: next.rows.length > 0 ? { ...others, [pantryId]: next } : others,
      };
    });
  // A write before the device copy has loaded would be saved over it.
  if (useScanListStore.persist.hasHydrated()) write();
  else void storeLoaded(useScanListStore).then(write);
}

/** The packages scanned and not saved, in every pantry: what a sign-out loses. */
export const unsavedPackagesNow = (): number =>
  Object.values(useScanListStore.getState().lists)
    .flatMap(list => list?.rows ?? [])
    .filter(row => !row.isSent)
    .reduce((sum, row) => sum + row.count, 0);
