/**
 * What each recipe write changes on the device, as a pending layer. The server's
 * answer writes its own rows; `commit` adds what it cannot state. A cook's draws
 * are the replica's rows.
 */
import type { ApolloCache } from '@apollo/client';
import type { LocalWrite } from '#apollo/pendingWrites/types';
import { writeEntityFields } from '#apollo/utils/localFirstFields';
import { isHeld } from '#apollo/utils/writeLocalEntity';
import type { CreateRecipeInput } from '#graphql/generated/schemaTypes';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  dropFavorite,
  linkSavedFavorite,
  offerSavedFolder,
  writeLocalFavorite,
  type SaveToFavoritesOptions,
} from '#features/recipes/cache/favorites';
import { moveSavedFolder } from '#features/recipes/cache/folders';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import {
  bumpStockFields,
  drawInsideFields,
} from '#entities/pantryItem/stockRows';
import type { RowMutator } from '#replica/rowWrites';
import { withCurrentMealVersion } from './cookReplay';
import {
  removeMyRecipesEdge,
  upsertMyRecipesEdge,
  writeLocalRecipe,
  type RecipeCreatedBy,
} from '#features/recipes/utils/recipeCacheWriters';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import { entityFields } from '#apollo/pendingWrites/entityFields';
import {
  AddRecipeToFavoritesDocument,
  CreateRecipeDocument,
  DeleteRecipeDocument,
  DeleteRecipeFolderDocument,
  ForkRecipeDocument,
  MarkRecipeAsCookedDocument,
  RemoveRecipeFromFavoritesDocument,
  UpdateFavoriteRecipeDocument,
  UpdateRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';

export type CreateRecipeInputs = {
  id: string;
  /** What the device shows; a fork's copy, which only the server makes. */
  recipe: CreateRecipeInput;
  createdBy: RecipeCreatedBy;
  ingredientIds: string[];
};

export const createRecipe: LocalWrite<CreateRecipeInputs> = {
  apply(cache, { inputs: { id, recipe, createdBy, ingredientIds } }) {
    writeLocalRecipe(cache, id, recipe, createdBy, ingredientIds);
  },
  commit(cache, { inputs: { id } }) {
    upsertMyRecipesEdge(cache, { __typename: 'Recipe', id });
  },
};

export type RemoveRecipeInputs = { recipeId: string };

const leaveMyRecipes: LocalWrite<RemoveRecipeInputs>['apply'] = (
  cache,
  { inputs },
) => {
  removeMyRecipesEdge(cache, inputs.recipeId);
};

export const removeRecipe: LocalWrite<RemoveRecipeInputs> = {
  apply: leaveMyRecipes,
  // The answer names the row, not the lists it left.
  commit: leaveMyRecipes,
};

export type AddFavoriteInputs = {
  savedRecipeId: string;
  recipeId: string;
  options: SaveToFavoritesOptions;
  now: string;
};

export const addFavorite: LocalWrite<AddFavoriteInputs> = {
  apply(cache, { inputs: { savedRecipeId, recipeId, options, now } }) {
    writeLocalFavorite(cache, savedRecipeId, recipeId, options, now);
  },
  // The server may converge the save on the row the user already has.
  commit(cache, { inputs: { savedRecipeId } }, data) {
    const payload: unknown = appliedPayload(data);
    const saved = isRecord(payload) ? payload.savedRecipe : undefined;
    if (
      !isRecord(saved) ||
      typeof saved.id !== 'string' ||
      typeof saved.recipeId !== 'string'
    ) {
      return;
    }
    linkSavedFavorite(
      cache,
      {
        id: saved.id,
        recipeId: saved.recipeId,
        folder: typeof saved.folder === 'string' ? saved.folder : null,
      },
      savedRecipeId,
    );
  },
};

export type RemoveFavoriteInputs = { recipeId: string };

const leaveFavorites: LocalWrite<RemoveFavoriteInputs>['apply'] = (
  cache,
  { inputs },
) => {
  dropFavorite(cache, inputs.recipeId);
};

export const removeFavorite: LocalWrite<RemoveFavoriteInputs> = {
  apply: leaveFavorites,
  // The answer states the recipe's `savedDetails`, not the list it left.
  commit: leaveFavorites,
};

export type SavedFieldsInputs = {
  /** Absent when the cache holds no saved row: the server still takes the edit. */
  savedRecipeId?: string;
  fields: Readonly<Record<string, unknown>>;
};

export const savedFields: LocalWrite<SavedFieldsInputs> = {
  apply(cache, { inputs: { savedRecipeId, fields } }) {
    if (!savedRecipeId) return;
    const row = { __typename: 'SavedRecipe', id: savedRecipeId };
    if (isHeld(cache, row)) writeEntityFields(cache, row, fields);
  },
  commit(cache, _write, data) {
    const payload: unknown = appliedPayload(data);
    const saved = isRecord(payload) ? payload.savedRecipe : undefined;
    if (isRecord(saved) && typeof saved.folder === 'string' && saved.folder) {
      offerSavedFolder(cache, saved.folder);
    }
  },
};

export type MoveFolderInputs = { folder: string; moveTo: string | null };

const moveFolderRows: LocalWrite<MoveFolderInputs>['apply'] = (
  cache,
  { inputs },
) => {
  moveSavedFolder(cache, inputs.folder, inputs.moveTo);
};

export const moveFolder: LocalWrite<MoveFolderInputs> = {
  apply: moveFolderRows,
  // The answer states only the folder's name and how many recipes moved.
  commit: moveFolderRows,
};

/** One reviewed draw: its stack, the tracking-unit change when the device can prove it, and the amount as stated. */
export interface CookDrawInputs {
  pantryItemId: string;
  /** In the stack's tracking unit; null when only the server can convert it. */
  delta: number | null;
  stated: { amount: number; unitId: string };
}

export type CookRecipeInputs = {
  /** A reviewed cook's draws; empty where the server picks the stacks. */
  draws: CookDrawInputs[];
  now: string;
  /** The planned meal the cook completes, and the cook's own id. */
  meal?: { id: string; cookingLogId: string };
};

/** A planned meal a cook completes shows done and linked to the cook. */
function completeMeal(
  cache: ApolloCache,
  { meal, now }: CookRecipeInputs,
): void {
  if (!meal) return;
  const row = { __typename: 'MealPlanItem', id: meal.id };
  if (!isHeld(cache, row)) return;
  writeEntityFields(cache, row, {
    isCompleted: true,
    completedAt: now,
    cookingLogId: meal.cookingLogId,
  });
}

/**
 * Held in the replica, a cook's answer reaches only the rows: the saved
 * recipe's count and last-cooked date, which stay in Apollo's cache, land here.
 */
function landSavedCounts(cache: ApolloCache, data: unknown): void {
  const payload: unknown = appliedPayload(data);
  const recipe = isRecord(payload) ? payload.recipe : undefined;
  const saved = isRecord(recipe) ? recipe.savedDetails : undefined;
  if (!isRecord(saved) || typeof saved.id !== 'string') return;
  const row = { __typename: 'SavedRecipe', id: saved.id };
  if (!isHeld(cache, row)) return;
  const { cookedCount, lastCookedAt } = saved;
  writeEntityFields(cache, row, {
    cookedCount: typeof cookedCount === 'number' ? cookedCount : undefined,
    lastCookedAt:
      typeof lastCookedAt === 'string' || lastCookedAt === null
        ? lastCookedAt
        : undefined,
  });
}

/**
 * A reviewed cook draws what it states on the stacks it names, at once, as a
 * use does: an exact count or what a package holds in its own unit. Anything
 * else waits for the server, whose stacks the feed brings.
 */
const cookRows: RowMutator<CookRecipeInputs> = {
  apply: (edit, { inputs: { draws, now } }) => {
    for (const { pantryItemId, delta, stated } of draws) {
      const stack = edit.read(PANTRY_ITEM_TABLE, pantryItemId);
      if (!stack) continue;
      const drawn =
        delta !== null
          ? bumpStockFields(stack, delta, now)
          : drawInsideFields(stack, stated.amount, stated.unitId, now);
      if (drawn) edit.patch(PANTRY_ITEM_TABLE, pantryItemId, drawn);
    }
  },
};

export const markRecipeAsCookedWrite = defineRowWrite(
  MarkRecipeAsCookedDocument,
  {
    rows: cookRows,
    prepare: withCurrentMealVersion,
    // A cook's planned meal and saved recipe stay in Apollo's cache. Held in
    // the replica, its answer reaches only the rows, so both land as it does.
    apollo: {
      apply: (cache, { inputs }) => completeMeal(cache, inputs),
      online: {
        commit: (cache, { inputs }, data) => {
          completeMeal(cache, inputs);
          landSavedCounts(cache, data);
        },
      },
    },
  },
);

/** The recipe writes the replica holds, for the kernel's list. */
export const RECIPE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  markRecipeAsCookedWrite,
];

// The rest of this feature's writes, held as layers in Apollo's cache.
export const createRecipeWrite = bindLocalWrite(
  CreateRecipeDocument,
  createRecipe,
);
export const forkRecipeWrite = bindLocalWrite(ForkRecipeDocument, {
  ...createRecipe,
  subject: { key: 'newRecipeId', mints: true },
});
export const updateRecipeWrite = bindLocalWrite(
  UpdateRecipeDocument,
  entityFields,
);
export const deleteRecipeWrite = bindLocalWrite(
  DeleteRecipeDocument,
  removeRecipe,
);
export const addRecipeToFavoritesWrite = bindLocalWrite(
  AddRecipeToFavoritesDocument,
  { ...addFavorite, subject: { mints: true } },
);
export const removeRecipeFromFavoritesWrite = bindLocalWrite(
  RemoveRecipeFromFavoritesDocument,
  { ...removeFavorite, subject: { key: 'recipeId' } },
);
export const updateFavoriteRecipeWrite = bindLocalWrite(
  UpdateFavoriteRecipeDocument,
  savedFields,
);
export const deleteRecipeFolderWrite = bindLocalWrite(
  DeleteRecipeFolderDocument,
  moveFolder,
);
