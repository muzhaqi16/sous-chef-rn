import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { useToday } from '#hooks/app/useToday';
import type { CurrentPlanAnswer } from '#features/mealPlan/types';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { GetMealPlansDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import {
  MealPlanOrderField,
  SortOrder,
  type MealPlanFilters,
  type MealPlanOrder,
} from '#graphql/generated/schemaTypes';
import { useIsLoggedOut } from '#hooks/auth/useIsLoggedOut';
import {
  heldFetchPolicy,
  type StandDownOptions,
} from '#hooks/apollo/standDownOptions';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useConnectionData } from '#hooks/utils/useConnectionData';
import {
  MealPlanDisplayFragmentDoc,
  type MealPlanDisplayFragment,
} from '#features/mealPlan/graphql/mealPlanFragments.generated';
import {
  isPlanActiveOn,
  resolveCurrentMealPlan,
} from '#features/mealPlan/utils/mealPlanFilters';

const PAGE_SIZE = 20;

const byStartDate = (direction: SortOrder): MealPlanOrder[] => [
  { field: MealPlanOrderField.StartDate, direction },
];

/** The Plan tab's list, which `useOfflineTabPreloading` warms. */
export const UNFILTERED_PLANS_VARIABLES = {
  first: PAGE_SIZE,
  filters: undefined,
  orderBy: byStartDate(SortOrder.Desc),
};

/** Plans overlapping today, nearest first: a handful covers every real case. */
const CURRENT_PLAN_PAGE_SIZE = 3;

interface MealPlanListOptions extends StandDownOptions {
  orderBy?: SortOrder;
  first?: number;
}

/** One cursor-paged `mealPlans` variant, materialized as display plans. */
export function useMealPlanList(
  filters: MealPlanFilters | undefined,
  {
    skip = false,
    fetchPolicy,
    orderBy = SortOrder.Desc,
    first = PAGE_SIZE,
  }: MealPlanListOptions = {},
) {
  const isLoggedOut = useIsLoggedOut();

  const skipped = isLoggedOut || skip;
  const {
    data: result,
    loading,
    error,
    refetch,
    observable,
    variables,
  } = useQuery(
    GetMealPlansDocument,
    skipped
      ? skipToken
      : {
          variables: { first, filters, orderBy: byStartDate(orderBy) },
          ...heldFetchPolicy(fetchPolicy),
        },
  );
  // `skipToken` keeps the last run's data even when the filters have moved on
  // (a new day's `startDate`), so a stood-down read answers only for the same
  // variant: a screen left covered keeps its plans, not another day's.
  const lastRunIsThisVariant =
    JSON.stringify([
      variables.filters ?? null,
      variables.orderBy,
      variables.first,
    ]) === JSON.stringify([filters ?? null, byStartDate(orderBy), first]);
  const data =
    isLoggedOut || (skip && !lastRunIsThisVariant) ? undefined : result;

  useApolloErrorLogger(GetMealPlansDocument, error);

  const connectionData = useConnectionData({
    data,
    selector: d => d.mealPlans,
    key: JSON.stringify([filters ?? null, orderBy]),
    loading,
    observable,
    refetch,
  });

  // Edges arrive as masked refs; a rename or a date change edits only the plan,
  // so each is read live for the list and the current-plan choice.
  const mealPlans = useFragmentList({
    fragment: MealPlanDisplayFragmentDoc,
    fragmentName: 'MealPlanDisplay',
    from: connectionData.items,
  }).filter((p): p is MealPlanDisplayFragment => p !== null);

  return {
    mealPlans,
    loading,
    error,
    // A query skipped from mount has no variables, so a refetch would send none.
    refetch: async () => {
      if (skipped) return;
      await refetch();
    },
    hasResult: data !== undefined,
    skipped: isLoggedOut,
    hasMore: connectionData.hasMore,
    loadingMore: connectionData.isLoadingMore,
    loadMore: connectionData.loadMore,
  };
}

/** A plan's list-card shape from the cache, whichever page or query loaded it. */
export function useMealPlanDisplay(
  planId: string | null,
): MealPlanDisplayFragment | null {
  const { data, complete } = useFragment({
    fragment: MealPlanDisplayFragmentDoc,
    fragmentName: 'MealPlanDisplay',
    from: planId ? { __typename: 'MealPlan', id: planId } : null,
  });
  return planId && complete ? data : null;
}

export function useMealPlans({
  skip,
  fetchPolicy,
  current: answer,
}: StandDownOptions & { current?: CurrentPlanAnswer } = {}) {
  const list = useMealPlanList(undefined, { skip, fetchPolicy });

  // `filters.startDate` keeps plans ending today or later, ascending, so the
  // current plan is on page one unless a full page overlaps today. Skipped once
  // the list holds a plan ACTIVE today, which beats any upcoming one, and while
  // `currentMealPlan` is asked or has named one: then only for the upcoming.
  const today = useToday();
  const listActive = list.mealPlans.some(plan => isPlanActiveOn(plan, today));
  const answered = useMealPlanDisplay(answer?.planId ?? null);
  const named = !!answer && (answer.waiting || answer.planId !== null);
  const current = useMealPlanList(
    { startDate: today },
    {
      orderBy: SortOrder.Asc,
      first: CURRENT_PLAN_PAGE_SIZE,
      skip: listActive || named || skip,
      fetchPolicy,
    },
  );

  // The list takes part too: offline, a new day's variant has no cached page.
  const currentPlan =
    resolveCurrentMealPlan(
      [
        ...(answered ? [answered] : []),
        ...current.mealPlans,
        ...list.mealPlans,
      ],
      today,
    ) ??
    list.mealPlans[0] ??
    null;

  return {
    state: {
      mealPlans: list.mealPlans,
      currentPlan,
      loading: list.loading,
      // True only while the very first response is in flight, so a
      // `cache-and-network` refetch over rendered content never flashes a skeleton.
      initialLoading: list.loading && !list.hasResult,
      error: list.error,
      // A response arrived, empty or not: "you have no plans" vs "no answer".
      hasResult: list.hasResult,
      // Signed out, so no query was sent: the screen shows its empty state.
      skipped: list.skipped,
      hasMore: list.hasMore,
      loadingMore: list.loadingMore,
    },
    actions: {
      refetch: list.refetch,
      loadMore: list.loadMore,
    },
  };
}
