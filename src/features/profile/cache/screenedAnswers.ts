import type { ApolloCache } from '@apollo/client';
import type { Query, Recipe } from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';

/** The root fields the server screens by every restriction the caller holds. */
const SCREENED_BY_HELD_RESTRICTIONS = [
  'recipeSuggestions',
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
