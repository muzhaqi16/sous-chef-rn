import { fromDateKey } from '#domain/dateKey';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { refreshedTogether } from '#utils/refreshOutcome';
import { useToday } from '#hooks/app/useToday';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import { readFeedAgain } from '#hooks/data/feedState';
import { useIsScreenFocused } from '#hooks/utils/useIsScreenFocused';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { useMealPlans } from '#features/mealPlan/hooks/useMealPlans';
import { useDailyMeals } from '#features/mealPlan/hooks/useDailyMeals';
import { useMealPlan } from '#features/mealPlan/screens/useMealPlan';
import { usePantrySuggestions } from '#features/recipes/hooks/usePantrySuggestions';
import { useToDisplayItems } from '#features/recipes/screens/recipeDisplayItems';
import { useSavedRecipeIds } from '#entities/recipe/recipeData';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useActiveShoppingListId } from '#features/shoppingList/hooks/useActiveShoppingListId';
import { useUnreadNotificationCount } from '#features/notifications/hooks/useUnreadNotificationCount';
import { useMealIsOver } from '#features/mealPlan/hooks/useMealIsOver';
import { usePlannedMealCook } from '#features/mealPlan/hooks/usePlannedMealCook';
import { useHeldPantryCounts } from '#features/pantry/hooks/useHeldPantryCounts';

/** How many of Recipes' pantry suggestions Today previews. */
export const SUGGESTION_PREVIEW = 3;

/** How many of the day's meals still ahead Today lists. */
const MEAL_PREVIEW = 3;

/** A section that answered, with what it holds or with nothing to hold. */
const isHeld = (section: DataState): boolean =>
  section !== 'loading' && section !== 'offline' && section !== 'error';

/**
 * Today's overview of the household. Its one network read, the suggestions,
 * stands down while Today is hidden and answers from the cache on return; the
 * rest are the device's rows.
 */
export function useTodayOverview() {
  const toDisplayItems = useToDisplayItems();
  const savedIds = useSavedRecipeIds();
  const isFocused = useIsScreenFocused();
  const today = useToday();

  const {
    pantry,
    noPantry,
    pantryLoading,
    currentHome,
    selectedHomeId,
    homeCount,
    isReady,
  } = useCurrentPantry();
  const unreadCount = useUnreadNotificationCount();

  // The pantry's stacks are counted on the device, by the API's rules.
  const held = useHeldPantryCounts(pantry?.id ?? null, today);
  const stats = held.counts ?? null;

  // The plan covering today, not the one last opened on the Meal Plan tab:
  // the plans are the device's, so it is named with no request.
  const {
    mealPlans,
    todaysPlan: currentPlan,
    hasResult: plansHaveResult,
    loading: plansLoading,
  } = useMealPlans();
  const {
    meals: planMeals,
    mealPlan: activePlan,
    refetch: refetchPlan,
  } = useMealPlan(currentPlan?.id ?? null);
  // Meals the device does not hold are not the same as nothing planned.
  const mealsState = useDataState({
    loading: plansLoading,
    hasResult: !!activePlan,
    isEmpty: false,
    skipped: plansHaveResult && !currentPlan,
  });
  const { dailyMeals } = useDailyMeals(planMeals, fromDateKey(today));
  const mealIsOver = useMealIsOver();
  const dayMeals = dailyMeals.flatMap(group =>
    group.items.map(item => ({ group, item })),
  );
  const meals = dayMeals
    .filter(
      ({ group, item }) => !item.isCompleted && !mealIsOver(group.mealType),
    )
    .slice(0, MEAL_PREVIEW)
    .map(({ group, item }) => ({
      id: item.id,
      item,
      mealTypeLabel: group.label,
      recipeId: item.recipe?.id ?? null,
    }));
  const { toggle: toggleMeal, cook } = usePlannedMealCook({
    mealPlan: activePlan,
    meals: meals.map(({ item }) => item),
    refetch: refetchPlan,
    startedFrom: 'today',
  });

  const suggestions = usePantrySuggestions(isFocused, {
    fetchPolicy: 'cache-first',
  });

  const {
    lists,
    state: listsState,
    refetch: refetchLists,
  } = useShoppingListsLite();
  const { refreshing, onRefresh } = usePullToRefresh(() =>
    refreshedTogether(
      suggestions ? [refetchLists(), suggestions.refresh()] : [refetchLists()],
    ),
  );
  const activeListId = useActiveShoppingListId(lists);
  const activeList = lists.find(list => list.id === activeListId);

  const hasNoHousehold = isReady && !selectedHomeId && homeCount === 0;
  const householdIsEmpty =
    (noPantry || stats?.totalItems === 0) &&
    plansHaveResult &&
    mealPlans.length === 0 &&
    listsState === 'empty';
  const isFirstRun = hasNoHousehold || householdIsEmpty;

  // Only the counts gate the screen: each other section shows when it arrives.
  // Until the pantry resolves there is nothing to ask, which is not an answer;
  // a home with no pantry has no counts to wait for.
  const countsState = useDataState({
    loading: held.loading || pantryLoading,
    hasResult: noPantry || stats !== null,
    isEmpty: false,
  });
  const state: DataState = isFirstRun ? 'empty' : countsState;

  return {
    householdName: currentHome?.name ?? null,
    /** How many homes the user is in; null until the homes have loaded. */
    homeCount: isReady ? homeCount : null,
    unreadCount,
    counts: stats
      ? {
          expired: stats.expiredCount,
          expiring: stats.expiringCount,
          lowStock: stats.lowStockCount,
          /** Everything the pantry holds. */
          total: stats.totalItems,
        }
      : null,
    /** `empty` is the first run: no household, or one with nothing in it yet. */
    state,
    /** The home is held and its counts are on their way: the tiles hold their place. */
    countsLoading: state === 'loading' && !!currentHome,
    /** The pantry's counts, the lists and today's plan are all held. */
    dataHeld: isHeld(state) && isHeld(listsState) && isHeld(mealsState),
    /** The first run starts by creating or joining a household. */
    needsHousehold: hasNoHousehold,
    // The counts and the lists are the feed's: it reads them again.
    retry: readFeedAgain,
    refreshing,
    /** Pull to refresh: every section asks again, and the spinner waits for all. */
    refresh: onRefresh,
    /** The first of today's meals not yet done and whose time has not passed. */
    meals,
    /** Today holds meals `meals` leaves out: done, passed, or past the preview. */
    moreMeals: dayMeals.length > meals.length,
    /** Ticks one of `meals`; absent for a person who may not edit the plan. */
    toggleMeal,
    /** The cook a ticked recipe meal opens, for `PlannedMealCook`. */
    cook,
    mealsState,
    // The plans are the feed's: it reads them again.
    retryMeals: readFeedAgain,
    suggestions: {
      items: suggestions
        ? toDisplayItems(
            suggestions.rows.slice(0, SUGGESTION_PREVIEW),
            savedIds,
          )
        : [],
      /** Asked and not yet answered: the section holds its rows' place. */
      loading: suggestions?.loading ?? false,
      /** Until they answer, the pantry decides: stocked unless it is known not to be. */
      fromPantry: suggestions?.loading
        ? !noPantry && stats?.totalItems !== 0
        : suggestions?.fromPantry ?? false,
    },
    shopping: activeList
      ? {
          id: activeList.id,
          name: activeList.name,
          itemsLeft: Math.max(
            activeList.totalItems - activeList.completedItems,
            0,
          ),
        }
      : null,
  };
}
