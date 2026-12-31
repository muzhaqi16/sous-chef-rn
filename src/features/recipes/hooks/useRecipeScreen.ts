import { useEffect, useState } from 'react';

import { useTranslation } from '#i18n';
import { usesWithoutAccount } from '#store/accessors';
import { useUnavailableReason } from '#store/useAppStore';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { filterByTerm } from '#hooks/search/useLocalSearch';
import { alertService } from '#services/alertService';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { useRecipeDiscovery } from '#features/recipes/hooks/useRecipeDiscovery';
import { useDietaryProfile } from '#features/profile/hooks/useDietaryProfile';
import { useRecipeFilters } from '#features/recipes/hooks/useRecipeFilters';
import {
  useRecipeSearch,
  type SearchOutcome,
} from '#features/recipes/hooks/useRecipeSearch';
import type { Intolerance } from '#domain/diet';
import type { RecipeFilters } from '#features/recipes/utils/recipeFilterOptions';
import { oneDietPerGroup } from '#domain/dietary';
import { useSavedRecipeIds } from '#entities/recipe/recipeData';
import {
  MAX_CATALOG_INGREDIENTS,
  acceptedIngredientNames,
} from '#domain/catalogRecipes';
import {
  toDisplayItems,
  type DisplayItem,
} from '#features/recipes/utils/recipeDisplayItems';

const tGlobal = translateIn('recipes');

/**
 * Why the list is empty: out of the API's reach, a read that didn't finish, a
 * search that found nothing, or nothing asked yet.
 */
export type RecipeEmptyReason = 'offline' | 'unfinished' | 'noMatch' | 'idle';

/**
 * By name, or by what the pantry holds. The API cannot combine the two, so they
 * are modes; the filters narrow either.
 */
export type RecipeSearchMode = 'name' | 'ingredients';

/** Says why a search showed less than it could, in the screen's words. */
function presentSearchOutcome(outcome: SearchOutcome): void {
  if (outcome.status === 'shown') {
    // Held recipes show; the catalog's may on a later search.
    if (outcome.partial) {
      toastService.info(tGlobal('recipes.catalogUnavailable'));
    }
    return;
  }
  if (outcome.status !== 'failed') return;
  switch (outcome.failure) {
    case 'offline':
      // A modal would cover the screen's own offline state.
      toastService.info(
        tGlobal(
          usesWithoutAccount()
            ? 'errors.searchNeedsAccount'
            : 'errors.offlineSearchUnavailable',
        ),
      );
      return;
    case 'rateLimited':
      alertService.alert(
        tGlobal('recipes.rateLimitTitle'),
        tGlobal('recipes.rateLimitMessage'),
      );
      return;
    case 'failed':
      alertService.alert(
        tGlobal('errors.searchFailed'),
        tGlobal('recipes.searchErrorMessage'),
      );
      return;
  }
}

export function useRecipeScreen() {
  const { t } = useTranslation('recipes');
  const unavailable = useUnavailableReason();
  const needsAccount = unavailable === 'needsAccount';

  // ── Dietary profile (for filter defaults + discovery tags) ──
  const { profile: dietaryProfile, restrictions } = useDietaryProfile();

  // The profile's diets, one of each group. Discovery and the search filters'
  // seed share them, so the two agree.
  const reconciledDiets = oneDietPerGroup(
    (restrictions ?? []).flatMap(r => (r.diet ? [r.diet] : [])),
  );
  const profileIntolerances: Intolerance[] = (restrictions ?? []).flatMap(r =>
    r.intolerance ? [r.intolerance] : [],
  );

  // ── Search ──
  const recipeSearch = useRecipeSearch();
  const {
    query: searchQuery,
    performed: searchPerformed,
    loading: searchLoading,
    loadingMore: searchLoadingMore,
  } = recipeSearch;
  const savedIds = useSavedRecipeIds();
  // Written here, not when a page arrives, so the list follows a language
  // change and a save.
  const searchResults = toDisplayItems(recipeSearch.rows, t, savedIds);
  const [selectedIngredients, setSelectedIngredients] = useState<Set<string>>(
    new Set(),
  );

  // Re-run the current search with an explicit filter set (state updates are
  // async, so the caller passes the next filters rather than reading state).
  const rerunSearchWithFilters = async (nextFilters: RecipeFilters) => {
    if (!recipeSearch.filtered) return;
    presentSearchOutcome(await recipeSearch.rerun(nextFilters));
  };

  // `useRecipeFilters` seeds itself from this once, so it waits for the diets.
  const profileFilters: RecipeFilters | null = restrictions
    ? {
        diet: reconciledDiets,
        intolerances: profileIntolerances,
        mealType: null,
        maxReadyTime: dietaryProfile?.maxCookTimeMinutes ?? null,
      }
    : null;

  const {
    activeFilters,
    activeFilterCount,
    applyFilters,
    removeFilter,
    clearFiltersAndSearchAgain,
  } = useRecipeFilters({
    profileFilters,
    onApplyFilters: nextFilters => {
      // A search failure is an outcome the rerun presents, never thrown.
      void rerunSearchWithFilters(nextFilters);
    },
  });

  // ── Discovery (includes pantry data), for the meal the filter names ──
  const discovery = useRecipeDiscovery(
    restrictions && {
      diets: reconciledDiets,
      intolerances: profileIntolerances,
    },
    activeFilters.mealType,
  );

  // The server matches a pantry's food to recipes.
  const canSearchByPantry = discovery.hasPantryItems && !needsAccount;
  const [chosenSearchMode, setSearchMode] = useState<RecipeSearchMode>('name');
  const searchMode: RecipeSearchMode = canSearchByPantry
    ? chosenSearchMode
    : 'name';
  // A search belongs to the mode that ran it, so switching modes drops it and
  // the list returns to suggestions. The picked ingredients stay picked.
  const switchSearchMode = (mode: RecipeSearchMode) => {
    if (mode === searchMode) return;
    recipeSearch.clear();
    setSearchMode(mode);
  };

  const { waitingForApi, retry: retrySearch } = recipeSearch;
  useEffect(() => {
    if (waitingForApi && !unavailable) {
      void retrySearch(activeFilters).then(presentSearchOutcome);
    }
  }, [waitingForApi, unavailable, retrySearch, activeFilters]);

  // ── Derived display state ──
  const showSearchResults = searchPerformed && searchResults.length > 0;
  // Out of the API's reach, a text search narrows the ideas by its words. A
  // search by ingredients has none, and no idea answers it.
  const narrowsIdeas =
    waitingForApi && searchQuery !== '' && !showSearchResults;
  const showDiscovery =
    (!searchPerformed || narrowsIdeas) && discovery.rows.length > 0;

  // The whole list is shown; pagination is real, not a client-side slice.
  const searchItems = showSearchResults ? searchResults : [];

  const searchHasMore = showSearchResults && recipeSearch.hasMore;

  const shownItems: DisplayItem[] = showSearchResults
    ? searchItems
    : showDiscovery
    ? toDisplayItems(discovery.rows, t, savedIds)
    : [];
  // A search that could not reach the API narrows what is on screen.
  const items: DisplayItem[] = waitingForApi
    ? [...filterByTerm(shownItems, searchQuery, ['title'])]
    : shownItems;

  // Image preloading is handled by ItemList internally — no duplicate effect needed

  // ── Actions ──
  const toggleIngredient = (name: string) => {
    // Counted as the API counts them, so a pick that adds no new name is kept.
    if (
      !selectedIngredients.has(name) &&
      acceptedIngredientNames([...selectedIngredients, name]).length >
        MAX_CATALOG_INGREDIENTS
    ) {
      toastService.info(
        t('recipes.ingredientLimitReached', { count: MAX_CATALOG_INGREDIENTS }),
      );
      return;
    }
    setSelectedIngredients(prev => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  const clearSelectedIngredients = () => {
    setSelectedIngredients(new Set());
  };

  const handleTextSearch = async (query: string) => {
    if (!query.trim()) return;
    presentSearchOutcome(await recipeSearch.search(query, activeFilters));
  };

  const handleIngredientSearch = async () => {
    // A name the API would refuse is left out, so it alone cannot be searched.
    if (acceptedIngredientNames([...selectedIngredients]).length === 0) {
      alertService.alert(
        tGlobal('recipes.noIngredientsSelectedTitle'),
        tGlobal('recipes.selectAtLeastOneIngredient'),
      );
      return;
    }
    presentSearchOutcome(
      await recipeSearch.searchByIngredients(
        Array.from(selectedIngredients),
        activeFilters,
      ),
    );
  };

  // The partial-results toast says to pull down: a pull goes on with a search
  // the catalog could not finish, and repeats any other.
  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(
    async () => {
      if (!searchPerformed) return discovery.refresh();
      presentSearchOutcome(await recipeSearch.retry(activeFilters));
      return null;
    },
  );

  const loadMoreSearch = async () => {
    presentSearchOutcome(await recipeSearch.loadMore());
  };

  // ── Empty state: null when it takes an account, which the screen offers ──
  const emptyStateConfig: {
    reason: RecipeEmptyReason;
    title: string;
    description: string;
    action?: { label: string; onPress: () => void };
  } | null = needsAccount
    ? null
    : unavailable === 'offline'
    ? {
        // Discovery and search both need the network. Saying "no recipes found"
        // offline blames the library for the connection.
        reason: 'offline',
        title: t('errors.notAvailableOffline'),
        description: t('errors.offlineSearchUnavailable'),
      }
    : searchPerformed && recipeSearch.failure !== null
    ? {
        // The alert said why; what stays says the search found nothing yet.
        reason: 'unfinished',
        title: t('recipes.discoveryFailedTitle'),
        description:
          recipeSearch.failure === 'rateLimited'
            ? t('recipes.rateLimitMessage')
            : t('recipes.discoveryFailedDescription'),
      }
    : searchPerformed && recipeSearch.partial
    ? {
        // The catalog was not searched: nothing says it holds no match.
        reason: 'unfinished',
        title: t('recipes.discoveryFailedTitle'),
        description: t('recipes.discoveryFailedDescription'),
      }
    : recipeSearch.filtered && activeFilterCount > 0
    ? {
        // No results under the filters a search took: say why and offer a
        // one-tap recovery, which keeps the search's words or ingredients.
        reason: 'noMatch',
        title: t('recipes.noRecipesFoundTitle'),
        description: t('recipes.noResultsFiltered', {
          count: activeFilterCount,
        }),
        action: {
          label: t('recipes.clearFiltersAction'),
          onPress: clearFiltersAndSearchAgain,
        },
      }
    : searchPerformed
    ? {
        reason: 'noMatch',
        title: t('recipes.noRecipesFoundTitle'),
        description: t('recipes.noRecipesFoundDescription'),
      }
    : discovery.failed
    ? {
        reason: 'unfinished',
        title: t('recipes.discoveryFailedTitle'),
        description: t('recipes.discoveryFailedDescription'),
      }
    : {
        reason: 'idle',
        title: t('recipes.discoverTitle'),
        description: t('recipes.discoverDescription'),
      };

  return {
    // Data
    discovery,
    pantryItems: discovery.pantryItems,
    discoveryHasMore: discovery.discoveryHasMore,
    loadMoreDiscovery: discovery.loadMoreDiscovery,
    items,

    // Search state
    canSearchByPantry,
    searchMode,
    switchSearchMode,
    searchQuery,
    searchResults,
    searchPerformed,
    searchLoading,
    searchLoadingMore,
    searchHasMore,
    loadMoreSearch,
    selectedIngredients,
    /**
     * The search shown took the filters, so they show over it; rows narrowed
     * while the API is out did not.
     */
    searchFiltered:
      recipeSearch.filtered && !(waitingForApi && items.length > 0),

    // Display
    showSearchResults,
    /** The rows on screen are ideas, not what a search found. */
    showsSuggestions: showDiscovery && items.length > 0 && !searchLoading,
    emptyStateConfig,

    // Filters
    activeFilters,
    activeFilterCount,
    applyFilters,
    removeFilter,
    clearFiltersAndSearchAgain,

    // Actions
    handleTextSearch,
    handleIngredientSearch,
    refreshing,
    handleRefresh,
    clearSearch: recipeSearch.clear,
    toggleIngredient,
    clearSelectedIngredients,
  };
}
