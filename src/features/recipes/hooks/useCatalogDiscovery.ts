import { useState } from 'react';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import { catalogIngredientNames } from '#domain/catalogRecipes';
import { defaultPantryOf } from '#domain/homePantries';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { useIsApiUnavailable } from '#store/useAppStore';
import type {
  DiscoveryDiet,
  RecipeResult,
} from '#features/recipes/domain/discovery';
import {
  ingredientChoices,
  type IngredientChoice,
} from '#features/recipes/domain/ingredientChoices';
import {
  useCatalogIdeas,
  type CatalogIdeasMode,
} from '#features/recipes/offline/discoveryData';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';
import { useToday } from '#hooks/app/useToday';
import type { RefreshOutcome } from '#utils/refreshOutcome';

const DISCOVERY_PAGE_SIZE = 15;

export interface CatalogDiscoveryResult {
  mode: CatalogIdeasMode;
  /** Any discovery's rows, so another source can stand in for these. */
  rows: readonly RecipeResult[];
  loading: boolean;
  /** Nothing to show: the API or the catalog failed, or the diet can't be read. */
  failed: boolean;
  /** Null when it reshuffles what it holds, or there is nothing to ask. */
  refresh: () => Promise<RefreshOutcome | null>;
  /** What the ingredient picker offers. */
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
 * The current home's default pantry, as discovery reads it: its stacks
 * (`held` is `undefined` until the feed has read the pantry), those with
 * something left, and the catalog ingredients among them.
 */
export function useDiscoveryPantry() {
  // From the cache: `useDefaultHome` owns the homes fetch.
  const { currentHome } = useCurrentHome();
  const pantryId = defaultPantryOf(currentHome)?.id ?? null;
  const held = usePantryItemsIn(pantryId);
  const pantryItems = (held ?? NO_STACKS).filter(stack => !hasRunOut(stack));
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
  /** Null until the device holds the person's own restrictions. */
  diet: DiscoveryDiet | null,
  { enabled = true }: { enabled?: boolean } = {},
): CatalogDiscoveryResult {
  const { pantryId, held, pantryItems, ingredients } = useDiscoveryPantry();
  const today = useToday();
  const apiUnavailable = useIsApiUnavailable();
  const stalled = useFeedStalled();
  /** Discovery waits for what is not held only while the feed can bring it. */
  const isAwaited = (isHeld: boolean) =>
    heldReadLoading({ held: isHeld, offline: apiUnavailable, stalled });
  const pantryPending = !!pantryId && isAwaited(held !== undefined);
  // Random ideas are screened by the person's diet: without it they could be
  // recipes the person avoids, so none is read.
  const dietMissing = diet === null && ingredients.length === 0;
  const mode = modeOf(
    enabled && !pantryPending && !dietMissing,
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

  const loading =
    enabled &&
    (pantryPending || (dietMissing && isAwaited(false)) || ideas.waiting);
  const isUnanswered = dietMissing || (page ? isDegraded(page) : ideas.failed);
  const failed = enabled && !loading && found.length === 0 && isUnanswered;

  const refresh = async () => {
    if (enabled && dietMissing) return readFeedAgain();
    if (mode === 'none') return null;
    if (mode === 'random' && page && !isDegraded(page)) {
      setShuffle({ of: page, order: shuffledIndices(answered.length) });
      return null;
    }
    return ideas.refetch();
  };

  return {
    mode,
    rows: found.slice(0, visible.count),
    loading,
    failed,
    refresh,
    pantryItems: ingredientChoices(pantryItems, today),
    hasPantryItems: pantryItems.length > 0,
    discoveryHasMore,
    loadMoreDiscovery,
  };
}
