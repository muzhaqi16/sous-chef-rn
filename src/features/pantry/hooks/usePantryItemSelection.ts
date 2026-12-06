import { usePantryRead } from '#features/pantry/hooks/usePantryRead';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { useRows } from '#replica/useRow';
import { usePantryItemMutations } from '#features/pantry/hooks/mutations/usePantryItemMutations';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { useDataState } from '#hooks/data/useDataState';

interface ExistingPantryIndex {
  /** catalog id -> the pantry row's id */
  existingItemMap: Map<string, string>;
  existingCatalogIds: Set<string>;
}

type StackRow = PantryItemRow | null;

// Keyed by the live rows array, replaced whenever a row changes, so a hit
// cannot go stale.
const indexCache = new WeakMap<readonly StackRow[], ExistingPantryIndex>();

/**
 * The React Compiler leaves this derivation uncached in a component body, so
 * it is cached explicitly against the rows' identity.
 */
function buildIndex(rows: readonly StackRow[]): ExistingPantryIndex {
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

  const { addItem } = usePantryIntake(pantryId ?? undefined);

  const rows = useRows(
    PANTRY_ITEM_TABLE,
    (data?.items ?? []).map(({ id }) => id),
  );
  const { existingItemMap, existingCatalogIds } = buildIndex(rows);

  return {
    existingItemMap,
    existingCatalogIds,
    loading,
    /** The pantry is held. */
    hasLoaded: !!data,
    state,
    refetch,
    addItem,
    /** Local-first: the row goes before the delete is sent. */
    removeItem,
  };
}
