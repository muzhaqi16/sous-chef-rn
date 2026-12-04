import { useEffect, useRef } from 'react';
import { skipToken, useQuery } from '@apollo/client/react';
import { useScopeServerState } from '#apollo/feed/rowFeed';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/data/useDataState';
import { MEALS_PAGE_SIZE } from '#features/mealPlan/utils/mealPlanPaging';
import { MEAL_PLAN_ROWS } from '#features/mealPlan/offline/mealPlanRowFeed';
import { MealPlanFiguresDocument } from './useMealPlanFigures.generated';

/**
 * What the server computes over a plan: its nutrition, goal progress, spend,
 * the lists it generated and what each meal drew from the pantry. Asked again
 * each time the server changes the plan, and not before the server holds it.
 */
export function useMealPlanFigures(planId: string | null) {
  const serverState = useScopeServerState(MEAL_PLAN_ROWS, planId);
  const asked = !!planId && serverState !== null;
  const result = useQuery(
    MealPlanFiguresDocument,
    asked
      ? {
          variables: { id: planId, mealsFirst: MEALS_PAGE_SIZE },
          refetchOn: false,
        }
      : skipToken,
  );
  useApolloErrorLogger(MealPlanFiguresDocument, result.error);

  const { refetch } = result;
  const askedFor = useRef(serverState);
  useEffect(() => {
    const previous = askedFor.current;
    askedFor.current = serverState;
    // From none held, the query starts by itself.
    if (previous !== null && serverState !== null && serverState !== previous) {
      void refetch();
    }
  }, [serverState, refetch]);

  const figures = result.data?.mealPlan ?? null;
  const state = useDataState({
    loading: result.loading && !result.data,
    error: result.error,
    hasResult: !!figures,
    isEmpty: false,
    skipped: !asked,
  });

  return {
    nutritionSummary: figures?.nutritionSummary ?? null,
    nutritionGoalProgress: figures?.nutritionGoalProgress ?? null,
    actualCost: figures?.actualCost ?? null,
    generatedListIds:
      figures?.generatedShoppingListsConnection.edges.map(
        ({ node }) => node.id,
      ) ?? [],
    usedPantryItemsOf: (mealId: string) =>
      figures?.mealPlanItemsConnection.edges.find(
        ({ node }) => node.id === mealId,
      )?.node.usedPantryItems ?? [],
    state,
    refetch: async () => {
      if (asked) await refetch();
    },
  };
}

export type MealPlanFigures = ReturnType<typeof useMealPlanFigures>;
