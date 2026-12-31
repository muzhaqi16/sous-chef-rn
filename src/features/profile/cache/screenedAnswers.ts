import type { ApolloCache } from '@apollo/client';
import type { Query, Recipe } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';

/** The one root field the server also ranks by the foods the caller dislikes. */
const RANKED_BY_DISLIKES = 'recipeSuggestions' satisfies keyof Query;

/** The root fields the server screens by every restriction the caller holds. */
const SCREENED_BY_HELD_RESTRICTIONS = [
  RANKED_BY_DISLIKES,
  'catalogRecipesByIngredients',
] satisfies ReadonlyArray<keyof Query>;

/** What the server screens the same way on each recipe. */
const SCREENED_ON_RECIPE = 'pantryMatch' satisfies keyof Recipe;

/**
 * Drops them once a restriction the server holds has changed, so a screen
 * showing one asks again rather than keep a recipe the change rules out. No
 * gc: a recipe a screen reads by id may be reachable only through them.
 */
export function dropScreenedAnswers(cache: ApolloCache): void {
  const entities: unknown = cache.extract();
  cache.batch({
    update: open => {
      for (const fieldName of SCREENED_BY_HELD_RESTRICTIONS) {
        open.evict({ id: 'ROOT_QUERY', fieldName });
      }
      for (const id of isRecord(entities) ? Object.keys(entities) : []) {
        if (id.startsWith('Recipe:')) {
          open.evict({ id, fieldName: SCREENED_ON_RECIPE });
        }
      }
    },
  });
}

/** Drops the suggestions, for a screen showing them to ask for their new order. */
export function dropRankedSuggestions(cache: ApolloCache): void {
  cache.evict({ id: 'ROOT_QUERY', fieldName: RANKED_BY_DISLIKES });
}
