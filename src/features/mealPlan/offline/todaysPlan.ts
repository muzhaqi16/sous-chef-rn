import type { ApolloClient } from '@apollo/client';
import type { FirstScope } from '#apollo/feed/rowFeed';
import { feedRowsOf, rawQuery } from '#apollo/feed/rowFeedParts';
import { MEAL_PLAN_ROW_TABLES } from '#entities/mealPlan/mealPlanRows.generated';
import { readPlanCovering } from '#entities/mealPlan/planReads';
import { keepRecipeCard } from '#entities/recipe/recipeData';
import type { RowStore } from '#replica/rowStore';
import { todayKey } from '#utils/dateUtils';
import { TodaysPlanDocument } from './todaysPlan.generated';

const planPage = async (
  client: ApolloClient,
  today: string,
  after: string | null,
) => {
  const { data, error } = await rawQuery(client, TodaysPlanDocument, {
    today,
    after,
  });
  if (data) return data.currentMealPlan ?? null;
  throw error instanceof Error
    ? error
    : new Error("Today's plan was not read", { cause: error });
};

/**
 * The plan covering today, picked by the API and read whole: Today shows its
 * meals while the reach and the other kinds are still being read. Null where
 * none covers today or one is held already; a page that fails throws. The
 * feed's own read brings the plan either way.
 */
export async function readTodaysPlan(
  client: ApolloClient,
  store: RowStore,
  mayAsk: () => boolean,
): Promise<FirstScope | null> {
  const today = todayKey();
  if (readPlanCovering(store, today) || !mayAsk()) return null;
  let page = await planPage(client, today, null);
  if (!page) return null;
  const { id } = page;
  const meals = page.mealPlanItemsConnection.edges.map(({ node }) => node);
  while (page.mealPlanItemsConnection.pageInfo.hasNextPage) {
    const { endCursor } = page.mealPlanItemsConnection.pageInfo;
    if (!endCursor || !mayAsk()) return null;
    page = await planPage(client, today, endCursor);
    // Another plan covers today since the first page.
    if (page?.id !== id) return null;
    meals.push(...page.mealPlanItemsConnection.edges.map(({ node }) => node));
  }
  return {
    id,
    rows: feedRowsOf(MEAL_PLAN_ROW_TABLES, [page, ...meals]),
    landing: () => {
      for (const { recipeCard } of meals) {
        if (recipeCard) keepRecipeCard(client.cache, recipeCard);
      }
    },
  };
}
