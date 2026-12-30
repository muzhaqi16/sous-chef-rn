import type { NewPantryItem } from '#entities/pantryItem/domain/newPantryItem';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';
import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItems } from '#entities/pantryItem/pantryItemData';
import { usePantryItemMutations } from '#features/pantry/hooks/mutations/usePantryItemMutations';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { useDataState } from '#hooks/app/useDataState';

interface ExistingPantryIndex {
  /** catalog id -> the pantry row's id, of the rows with something left */
  existingItemMap: Map<string, string>;
  existingCatalogIds: Set<string>;
}

// Keyed by the live stacks array, replaced whenever a stack changes, so a hit
// cannot go stale.
const indexCache = new WeakMap<readonly PantryItem[], ExistingPantryIndex>();

/**
 * The React Compiler leaves this derivation uncached in a component body, so
 * it is cached explicitly against the rows' identity.
 */
function buildIndex(stacks: readonly PantryItem[]): ExistingPantryIndex {
  const cached = indexCache.get(stacks);
  if (cached) return cached;

  const existingItemMap = new Map<string, string>();
  const existingCatalogIds = new Set<string>();
  for (const pantryItem of stacks) {
    const catalogId = pantryItem.itemId;
    if (catalogId && !hasRunOut(pantryItem)) {
      existingItemMap.set(catalogId, pantryItem.id);
      existingCatalogIds.add(catalogId);
    }
  }
  const index = { existingItemMap, existingCatalogIds };
  indexCache.set(stacks, index);
  return index;
}

/**
 * Which catalog items a pantry holds some of, and the two writes that change that.
 * Public: onboarding's picker needs it before any pantry screen mounts, and the
 * pantry's documents and row shape are this feature's to know.
 */
export function usePantryItemSelection(pantryId: string | null | undefined) {
  const { data, loading, refetch } = usePantryRead(pantryId);
  const state = useDataState({
    loading,
    hasResult: data !== undefined,
    isEmpty: false,
    skipped: !pantryId,
  });

  const { removeItem } = usePantryItemMutations({
    pantryId: pantryId ?? undefined,
  });

  const intake = usePantryIntake(pantryId ?? undefined);

  const stacks = usePantryItems((data?.items ?? []).map(({ id }) => id));
  const { existingItemMap, existingCatalogIds } = buildIndex(stacks);

  return {
    existingItemMap,
    existingCatalogIds,
    loading,
    /** The pantry is held. */
    hasLoaded: !!data,
    state,
    refetch,
    /** Several go in at a tap, so none is said on its own. */
    addItem: (itemName: string, stack: NewPantryItem) =>
      intake.addItem(itemName, stack, { quiet: true }),
    /** Local-first: the row goes before the delete is sent. */
    removeItem,
  };
}
