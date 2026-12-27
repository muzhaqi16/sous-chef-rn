import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import type { MadeList } from '#features/mealPlan/domain/madeList';
import { zustandStorage } from '#store/deviceStorage';
import {
  hydrateWhenStarted,
  persistStore,
  storeLoaded,
} from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

/** The lists made longest ago go first: by then they are shopped. */
const MAX_KEPT = 20;

interface MadeListsState {
  /** What making each list decided, by the list's id, the latest last. */
  lists: Readonly<Record<string, MadeList>>;
}

const useMadeListsStore = create<MadeListsState>()(
  persistStore((): MadeListsState => ({ lists: {} }), {
    name: 'sous-chef-made-lists',
    storage: createJSONStorage(() => zustandStorage),
    skipHydration: true,
    version: 3,
    migrate: () => ({ lists: {} }),
  }),
);

hydrateWhenStarted(useMadeListsStore);

registerSessionScopedStore('madeLists', () =>
  useMadeListsStore.setState({ lists: {} }),
);

/** What making the list decided, live; undefined for one no plan made here. */
export const useMadeList = (listId: string | null): MadeList | undefined =>
  useMadeListsStore(state => (listId ? state.lists[listId] : undefined));

/** What making the list decided, as it is now. */
export const madeListNow = (listId: string): MadeList | undefined =>
  useMadeListsStore.getState().lists[listId];

/** Notes that the person saw the list's check offered; false where they had. */
export function noteCheckOffered(listId: string): boolean {
  const { lists } = useMadeListsStore.getState();
  const made = lists[listId];
  if (!made || made.isCheckOffered) return false;
  useMadeListsStore.setState({
    lists: { ...lists, [listId]: { ...made, isCheckOffered: true } },
  });
  return true;
}

/** Sets what making the list decided, from what is kept of it now. */
export async function updateMadeList(
  listId: string,
  next: (made: MadeList | undefined) => MadeList | undefined,
): Promise<void> {
  await storeLoaded(useMadeListsStore);
  useMadeListsStore.setState(({ lists }) => {
    const { [listId]: made, ...others } = lists;
    const updated = next(made);
    if (!updated) return { lists: others };
    const kept = Object.entries(others).slice(1 - MAX_KEPT);
    return { lists: { ...Object.fromEntries(kept), [listId]: updated } };
  });
}
