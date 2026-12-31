import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import {
  mergeConnectionByNodeId,
  type CachedConnection,
  type CachedEdge,
} from '#apollo/cacheFieldPolicies';

/**
 * What the server computes for each of a plan's meals, looked up by meal. The
 * cursor is always the last page's read, so reading the first page again owes
 * the later ones again; until they land, their meals keep the last answer.
 */
export const mealPlanTypePolicies: StrictTypedTypePolicies = {
  MealPlan: {
    fields: {
      mealPlanItemsConnection: {
        ...mergeConnectionByNodeId(false),
        merge(
          existing: CachedConnection | undefined,
          incoming: CachedConnection,
        ): CachedConnection {
          const byMeal = new Map<string | undefined, CachedEdge>();
          for (const { edges = [] } of [existing ?? {}, incoming]) {
            for (const edge of edges) byMeal.set(edge.node?.__ref, edge);
          }
          return { ...incoming, edges: [...byMeal.values()] };
        },
      },
    },
  },
};
