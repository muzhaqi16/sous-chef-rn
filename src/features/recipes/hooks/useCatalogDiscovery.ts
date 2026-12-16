import { useState } from 'react';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import { catalogIngredientNames } from '#domain/catalogRecipes';
import { defaultPantryOf } from '#domain/homePantries';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { useIsApiUnavailable } from '#store/useAppStore';
import type {
  DiscoveryDiet,
  RecipeResult,
} from '#features/recipes/domain/discovery';
import {
  useCatalogIdeas,
  type CatalogIdeasMode,
} from '#features/recipes/offline/discoveryData';

const DISCOVERY_PAGE_SIZE = 15;

/** A pantry item the ingredient picker offers, by its name. */
type IngredientChoice = Pick<PantryItem, 'id' | 'name'>;

export interface CatalogDiscoveryResult {
  mode: CatalogIdeasMode;
  /** Any discovery's rows, so another source can stand in for these. */
  rows: readonly RecipeResult[];
  loading: boolean;
  /** A refresh is in flight. */
  refreshing: boolean;
  /** Nothing to show because the API failed or could not ask the catalog. */
  failed: boolean;
  refresh: () => Promise<void>;
  pantryItems: IngredientChoice[];
  hasPantryItems: boolean;
  discoveryHasMore: boolean;
  loadMoreDiscovery: () => void;
}

function modeOf(ready: boolean, ingredientCount: number): CatalogIdeasMode {
  if (!ready) return 'none';
  return ingredientCount > 0 ? 'pantry' : 'random';
}

const NO_RESULTS: readonly RecipeResult[] = [];

const NO_STACKS: readonly PantryItem[] = [];

const choiceOf = ({ id, name }: IngredientChoice): IngredientChoice => ({
  id,
  name,
});

/** Every index below `count`, in a random order. */
function shuffledIndices(count: number): number[] {
  return Array.from({ length: count }, (_, index) => ({
    index,
    rank: Math.random(),
  }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ index }) => index);
}

/** Answered without the catalog, so asking again may find more. */
const isDegraded = (page: { isCatalogAvailable: boolean }): boolean =>
  !page.isCatalogAvailable;

/**
 * The current home's default pantry, as discovery reads it: its held stacks
 * (`held` is `undefined` until the feed has read the pantry) and the catalog
 * ingredients among them.
 */
export function useDiscoveryPantry() {
  // From the cache: `useDefaultHome` owns the homes fetch.
  const { currentHome } = useCurrentHome();
  const pantryId = defaultPantryOf(currentHome)?.id ?? null;
  const held = usePantryItemsIn(pantryId);
  const pantryItems = held ?? NO_STACKS;
  return {
    pantryId,
    held,
    pantryItems,
    ingredients: catalogIngredientNames(pantryItems.map(item => item.name)),
  };
}

/**
 * Catalog recipes the pantry can make, or random ones screened by the dietary
 * profile when it is empty: one page from the API, shown a screenful at a
 * time. Not `enabled`, only the ingredient picker's pantry watch runs.
 */
export function useCatalogDiscovery(
  /** Null until the person's dietary profile has answered. */
  diet: DiscoveryDiet | null,
  { enabled = true }: { enabled?: boolean } = {},
): CatalogDiscoveryResult {
  const { pantryId, held, pantryItems, ingredients } = useDiscoveryPantry();
  const apiUnavailable = useIsApiUnavailable();
  // Only a pantry not yet held holds discovery back, while the API can answer.
  const pantryPending = !!pantryId && held === undefined && !apiUnavailable;
  // Random ideas are screened by the person's diet, so they wait for it: read
  // before the profile answers, they would be recipes the person avoids.
  const dietPending = diet === null && ingredients.length === 0;
  const mode = modeOf(
    enabled && !pantryPending && !dietPending,
    ingredients.length,
  );

  const ideas = useCatalogIdeas(mode, ingredients, diet);
  const { page } = ideas;
  const answered = page?.results ?? NO_RESULTS;

  // The API serves everyone one random draw for a day, so refreshing it
  // reorders the draw held; a new page drops the order.
  const [shuffle, setShuffle] = useState<{
    of: typeof page;
    order: number[];
  } | null>(null);
  const shuffled = shuffle?.of === page ? shuffle : null;
  const found = shuffled
    ? shuffled.order.flatMap(index => {
        const row = answered[index];
        return row ? [row] : [];
      })
    : answered;

  // A screenful at a time, from the top again for a new list or order.
  const list = shuffled ?? page;
  const [visible, setVisible] = useState({
    of: list,
    count: DISCOVERY_PAGE_SIZE,
  });
  if (visible.of !== list) {
    setVisible({ of: list, count: DISCOVERY_PAGE_SIZE });
  }

  const discoveryHasMore = visible.count < found.length;
  const loadMoreDiscovery = () => {
    if (!discoveryHasMore) return;
    setVisible(prev => ({
      ...prev,
      count: Math.min(prev.count + DISCOVERY_PAGE_SIZE, found.length),
    }));
  };

  const loading = enabled && (pantryPending || dietPending || ideas.waiting);
  const failed =
    mode !== 'none' &&
    !loading &&
    found.length === 0 &&
    (page ? isDegraded(page) : ideas.failed);

  // Set by `refresh` only: a resync refetches the same page unseen.
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    if (mode === 'none') return;
    if (mode === 'random' && page && !isDegraded(page)) {
      setShuffle({ of: page, order: shuffledIndices(answered.length) });
      return;
    }
    await executeRefreshWithFinally(ideas.refetch, setRefreshing);
  };

  return {
    mode,
    rows: found.slice(0, visible.count),
    loading,
    refreshing: mode !== 'none' && refreshing,
    failed,
    refresh,
    pantryItems: pantryItems.map(choiceOf),
    hasPantryItems: pantryItems.length > 0,
    discoveryHasMore,
    loadMoreDiscovery,
  };
}
