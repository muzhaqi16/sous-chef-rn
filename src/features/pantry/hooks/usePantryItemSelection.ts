import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { useRowFragmentList } from '#replica/useRowFragment';
import {
  UsePantryItemSelection_PantryItemFragmentDoc,
  type UsePantryItemSelection_PantryItemFragment,
} from './usePantryItemSelection.generated';
import { usePantryItemMutations } from '#features/pantry/hooks/mutations/usePantryItemMutations';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { extractNodes } from '#utils/connectionUtils';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useDataState } from '#hooks/data/useDataState';

interface ExistingPantryIndex {
  /** catalog id -> the pantry row's id */
  existingItemMap: Map<string, string>;
  existingCatalogIds: Set<string>;
}

type PantryRow = UsePantryItemSelection_PantryItemFragment | null;

// Keyed by the live rows array, which Apollo replaces whenever a row changes,
// so a hit cannot go stale.
const indexCache = new WeakMap<readonly PantryRow[], ExistingPantryIndex>();

/**
 * The React Compiler leaves this derivation uncached in a component body, so
 * it is cached explicitly against the rows' identity.
 */
function buildIndex(rows: readonly PantryRow[]): ExistingPantryIndex {
  const cached = indexCache.get(rows);
  if (cached) return cached;

  const existingItemMap = new Map<string, string>();
  const existingCatalogIds = new Set<string>();
  for (const pantryItem of rows) {
    if (!pantryItem) continue;
    const catalogId = pantryItem.item.id;
    if (catalogId) {
      existingItemMap.set(catalogId, pantryItem.id);
      existingCatalogIds.add(catalogId);
    }
  }
  const index = { existingItemMap, existingCatalogIds };
  indexCache.set(rows, index);
  return index;
}

/**
 * Which catalog items a pantry holds, and the two writes that change that.
 * Public: onboarding's picker needs it before any pantry screen mounts, and the
 * pantry's documents and row shape are this feature's to know.
 */
export function usePantryItemSelection(pantryId: string | null | undefined) {
  const { data, loading, error, refetch } = usePantryRead(pantryId, {
    itemsFirst: 100,
  });
  const held = usePreservedQueryData(data, undefined, pantryId ?? '');
  const state = useDataState({
    loading,
    error,
    hasResult: held !== undefined,
    isEmpty: false,
    skipped: !pantryId,
  });

  const { removeItem } = usePantryItemMutations({
    pantryId: pantryId ?? undefined,
  });

  const { addItem } = usePantryIntake(pantryId ?? undefined);

  const nodes = extractNodes(held?.pantry?.itemsConnection);
  const onRows = heldReplica() !== null;
  const cachedRows = useFragmentList({
    fragment: UsePantryItemSelection_PantryItemFragmentDoc,
    fragmentName: 'usePantryItemSelection_pantryItem',
    from: onRows ? [] : nodes,
  });
  const heldRows = useRowFragmentList(PANTRY_ITEM_TABLE, {
    fragment: UsePantryItemSelection_PantryItemFragmentDoc,
    fragmentName: 'usePantryItemSelection_pantryItem',
    ids: onRows ? nodes.map(({ id }) => id) : [],
  });
  const rows = onRows ? heldRows : cachedRows;
  const { existingItemMap, existingCatalogIds } = buildIndex(rows);

  return {
    existingItemMap,
    existingCatalogIds,
    loading,
    /**
     * Whether the pantry read has anything to show. `cache-and-network` reports
     * `loading: true` on EVERY mount whatever the cache holds, so a caller that
     * gates on `loading` alone blanks the screen on every revisit.
     */
    hasLoaded: !!held?.pantry,
    state,
    refetch,
    addItem,
    /** Local-first: the row leaves the cache before the delete fires. */
    removeItem,
  };
}
