import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import {
  mergeConnectionByNodeId,
  type CachedConnection,
  type CachedEdge,
} from '#apollo/cacheFieldPolicies';

/**
 * What the server computes for each row of a connection read whole, looked up
 * by row. The cursor is always the last page's read, so reading the first page
 * again owes the later ones again; until they land, their rows keep the last answer.
 */
const computedPerRow = {
  ...mergeConnectionByNodeId(false),
  merge(
    existing: CachedConnection | undefined,
    incoming: CachedConnection,
  ): CachedConnection {
    const byRow = new Map<string | undefined, CachedEdge>();
    for (const { edges = [] } of [existing ?? {}, incoming]) {
      for (const edge of edges) byRow.set(edge.node?.__ref, edge);
    }
    return { ...incoming, edges: [...byRow.values()] };
  },
};

export const mealPlanTypePolicies: StrictTypedTypePolicies = {
  MealPlan: {
    fields: { mealPlanItemsConnection: computedPerRow },
  },
  Query: {
    fields: { mealTemplatesConnection: computedPerRow },
  },
};
