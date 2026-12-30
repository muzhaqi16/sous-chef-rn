import type { FieldPolicy, StoreObject } from '@apollo/client';
import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import {
  mergeConnectionByNodeId,
  readByIdFromCache,
} from '#apollo/cacheFieldPolicies';

/**
 * A catalog page: one answered without the catalog never replaces a complete
 * one, so a refresh during an outage keeps the list.
 */
const catalogPage: FieldPolicy<StoreObject> = {
  merge(existing, incoming, { readField }) {
    if (readField<boolean>('isCatalogAvailable', incoming) !== false) {
      return incoming;
    }
    return existing !== undefined &&
      readField<boolean>('isCatalogAvailable', existing) === true
      ? existing
      : incoming;
  },
};

/**
 * A recipe merges field-wise. Ingredients are ONE list whatever arguments read
 * them: two selections paging it differently hold the same rows.
 */
export const recipesTypePolicies: StrictTypedTypePolicies = {
  Recipe: {
    merge: true, // Enable automatic field-level merging for partial data
    fields: {
      ingredientsConnection: mergeConnectionByNodeId(false),
      // No `today`: a new day keeps the last match until the server answers for
      // it. `$screenedBy` is no argument: the lists keep a match with the diets
      // it was judged by, so it never opens a visit judged by others.
      pantryMatch: { keyArgs: ['pantryId', 'servingsToCook', '$screenedBy'] },
    },
  },
  // Read whole by the lists, and for its diet alone by a recipe's page.
  RecipePantryMatch: { merge: true },
  Query: {
    fields: {
      recipe: readByIdFromCache('Recipe'),
      // A ranking for one home: a new answer replaces the last, never merges,
      // and one home's never answers for another's. A screened ranking is its
      // own entry: an unscreened one must never answer for it. No `today`: a new
      // day keeps the last ranking until the server answers for it.
      recipeSuggestions: {
        keyArgs: ['homeId', 'shouldExcludeDietaryConflicts'],
        merge: (_existing: unknown, incoming: unknown) => incoming,
      },
      catalogRecipesByIngredients: catalogPage,
      randomCatalogRecipes: catalogPage,
    },
  },
};
