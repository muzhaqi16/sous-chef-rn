import { fromDateKey } from '#domain/dateKey';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { refreshedTogether } from '#utils/refreshOutcome';
import { useToday } from '#hooks/app/useToday';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import { readFeedAgain } from '#hooks/data/feedState';
import { useIsScreenFocused } from '#hooks/utils/useIsScreenFocused';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { useMealsOnDays } from '#entities/mealPlan/mealPlanData';
import type { PlacedMeal } from '#entities/mealPlan/domain/mealPlan';
import { isPlanActiveOn } from '#features/mealPlan/domain/planInView';
import { useMealPlans } from '#features/mealPlan/hooks/useMealPlans';
import { useDailyMeals } from '#features/mealPlan/hooks/useDailyMeals';
import { usePantrySuggestions } from '#features/recipes/hooks/usePantrySuggestions';
import { useToDisplayItems } from '#features/recipes/hooks/useToDisplayItems';
import { useSavedRecipeIds } from '#entities/recipe/recipeData';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useActiveShoppingListId } from '#features/shoppingList/hooks/useActiveShoppingListId';
import { useUnreadNotificationCount } from '#features/notifications/hooks/useUnreadNotificationCount';
import { useMealIsOver } from '#features/mealPlan/hooks/useMealIsOver';
import { usePlannedMealCook } from '#features/mealPlan/hooks/usePlannedMealCook';
import { useHeldPantryCounts } from '#features/pantry/hooks/useHeldPantryCounts';
import { useSelectedMealPlanId } from '#store/useAppStore';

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

  // Every plan covering today, whichever one the Plan tab shows: a home can
  // hold several for the same days.
  const {
    mealPlans,
    hasResult: plansHaveResult,
    loading: plansLoading,
  } = useMealPlans();
  const todaysPlans = mealPlans.filter(plan => isPlanActiveOn(plan, today));
  const planOf = (meal: PlacedMeal) =>
    todaysPlans.find(plan => plan.id === meal.mealPlanId) ?? null;
  const todaysMeals = useMealsOnDays({ startsOn: today, endsOn: today }).filter(
    meal => planOf(meal) !== null,
  );
  const { dailyMeals } = useDailyMeals(todaysMeals, fromDateKey(today));
  const mealIsOver = useMealIsOver();
  const dayMeals = dailyMeals.flatMap(group =>
    group.items.map(item => ({ group, item })),
  );
  const listedMeals = dayMeals
    .filter(
      ({ group, item }) => !item.isCompleted && !mealIsOver(group.mealType),
    )
    .slice(0, MEAL_PREVIEW);
  const { toggleOn, cook } = usePlannedMealCook({
    meals: listedMeals.map(({ item }) => item),
    planOf,
    refetch: readFeedAgain,
    startedFrom: 'today',
  });
  const meals = listedMeals.map(({ group, item }) => {
    const plan = planOf(item);
    return {
      id: item.id,
      item,
      mealTypeLabel: group.label,
      /** Its plan's name, where several plans cover today. */
      planName: todaysPlans.length > 1 ? plan?.name : undefined,
      recipeId: item.recipe?.id ?? null,
      /** Ticks it; absent for a person who may not edit its plan. */
      onToggle: toggleOn(plan),
    };
  });
  // No meal to show is an answer only once every plan is held.
  const mealsState = useDataState({
    loading: plansLoading,
    hasResult: plansHaveResult || meals.length > 0,
    isEmpty: false,
  });
  const pickedPlanId = useSelectedMealPlanId();
  const nextMeal = listedMeals[0] ?? dayMeals[0];
  const planToShow =
    nextMeal?.item.mealPlanId ??
    (todaysPlans.find(plan => plan.id === pickedPlanId) ?? todaysPlans[0])?.id;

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
    /** The plan the Plan tab opens on from here: the next meal's, else today's. */
    planToShow,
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
