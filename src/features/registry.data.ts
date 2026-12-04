/**
 * Every feature's part in the write kernel: its local-first writes, and how
 * the queue restates and settles its replays. The kernel's registries key it
 * by operation (`localWriteRegistry`, `preparationRegistry`,
 * `replayRegistry`). Its own list, not a manifest field, for the reason
 * `registry.cache.ts` gives (`launchPathWeight.test.ts`). Nothing here may
 * reach back into those registries: they import this at load.
 */
import type { DocumentNode } from 'graphql';
import {
  ConsumptionUnitsForPantryItemDocument,
  RestockUnitsForPantryItemDocument,
} from './pantry/graphql/pantry.generated';
import {
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  DeleteMealPlanItemDocument,
} from './mealPlan/graphql/mealPlan.generated';
import { DeleteMealTemplateDocument } from './mealPlan/graphql/mealTemplate.generated';
import {
  DeleteNotificationDocument,
  MarkNotificationAsReadDocument,
} from './notifications/graphql/notificationMutations.generated';
import { ChangePantryItemUnitDocument } from './pantry/hooks/usePantryUnitChange.generated';
import {
  reconcileCreateMealPlanItemReplay,
  settleGoneMealPlan,
  settleGoneMealPlanItem,
  settleGoneMealTemplate,
} from './mealPlan/offline/replayReconcilers';
import { removeGoneNotification } from './notifications/offline/replayReconcilers';
import type {
  RefusedRowsNarrower,
  ReplayReconciler,
} from '#apollo/offlineQueue/types';
import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import {
  addUsualStoreWrite,
  createStoreWrite,
  LOCATION_ROW_WRITES,
  removeUsualStoreWrite,
  updateSuggestionDismissalWrite,
  updateUsualStoreWrite,
} from './catalog/offline/localWrites';
import {
  HOME_ROW_WRITES,
  markHomeAsDefaultWrite,
} from './home/offline/localWrites';
import {
  createMealPlanItemWrite,
  createMealPlanWrite,
  createMealTemplateItemWrite,
  createMealTemplateWrite,
  deleteMealPlanItemWrite,
  deleteMealPlanWrite,
  deleteMealTemplateItemWrite,
  deleteMealTemplateWrite,
  updateMealPlanItemWrite,
  updateMealPlanWrite,
  updateMealTemplateItemWrite,
  updateMealTemplateWrite,
} from './mealPlan/offline/localWrites';
import {
  bulkDeleteNotificationsWrite,
  deleteNotificationWrite,
  markAllNotificationsAsReadWrite,
  markNotificationAsReadWrite,
} from './notifications/offline/localWrites';
import { PANTRY_ROW_WRITES } from './pantry/offline/localWrites';
import {
  addBrandToListWrite,
  addDietaryRestrictionWrite,
  createBrandListWrite,
  deleteBrandListWrite,
  removeBrandFromListWrite,
  removeDietaryRestrictionWrite,
  updateBrandListWrite,
  updateDietaryProfileWrite,
  PROFILE_ROW_WRITES,
} from './profile/offline/localWrites';
import { RECEIPT_ROW_WRITES } from './receipts/offline/localWrites';
import {
  addRecipeToFavoritesWrite,
  createRecipeWrite,
  deleteRecipeFolderWrite,
  deleteRecipeWrite,
  forkRecipeWrite,
  RECIPE_ROW_WRITES,
  removeRecipeFromFavoritesWrite,
  updateFavoriteRecipeWrite,
  updateRecipeWrite,
} from './recipes/offline/localWrites';
import { LIST_ROW_WRITES } from './shoppingList/offline/localWrites';
import type { RegisteredBinding } from '#apollo/pendingWrites/types';
import type {
  RegisteredRowWrite,
  ReplayHooks,
} from '#apollo/pendingWrites/defineRowWrite';

type ByOperation<T> = ReadonlyArray<readonly [DocumentNode, T]>;

/** Each feature's local-first writes, as the bindings its hooks send; the kernel adds its own. */
export const FEATURE_LOCAL_WRITES: readonly RegisteredBinding[] = [
  createStoreWrite,
  addUsualStoreWrite,
  updateUsualStoreWrite,
  removeUsualStoreWrite,
  createMealPlanWrite,
  updateMealPlanWrite,
  deleteMealPlanWrite,
  createMealPlanItemWrite,
  updateMealPlanItemWrite,
  deleteMealPlanItemWrite,
  createMealTemplateWrite,
  updateMealTemplateWrite,
  deleteMealTemplateWrite,
  createMealTemplateItemWrite,
  updateMealTemplateItemWrite,
  deleteMealTemplateItemWrite,
  createRecipeWrite,
  forkRecipeWrite,
  updateRecipeWrite,
  deleteRecipeWrite,
  addRecipeToFavoritesWrite,
  removeRecipeFromFavoritesWrite,
  updateFavoriteRecipeWrite,
  deleteRecipeFolderWrite,
  markHomeAsDefaultWrite,
  updateDietaryProfileWrite,
  addDietaryRestrictionWrite,
  removeDietaryRestrictionWrite,
  createBrandListWrite,
  updateBrandListWrite,
  deleteBrandListWrite,
  addBrandToListWrite,
  removeBrandFromListWrite,
  markNotificationAsReadWrite,
  markAllNotificationsAsReadWrite,
  deleteNotificationWrite,
  bulkDeleteNotificationsWrite,
  updateSuggestionDismissalWrite,
];

/**
 * Each feature's replica writes, one declaration each (`defineRowWrite`): the
 * queue's settings, the rows it changes and how its replay settles.
 */
export const FEATURE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  ...LOCATION_ROW_WRITES,
  ...HOME_ROW_WRITES,
  ...RECEIPT_ROW_WRITES,
  ...RECIPE_ROW_WRITES,
  ...PROFILE_ROW_WRITES,
  ...PANTRY_ROW_WRITES,
  ...LIST_ROW_WRITES,
];

/** One replay hook, as every row write declaring it names it. */
const declared = <K extends keyof ReplayHooks>(
  key: K,
): ByOperation<NonNullable<ReplayHooks[K]>> =>
  FEATURE_ROW_WRITES.flatMap(
    ({ document, replay }): ByOperation<NonNullable<ReplayHooks[K]>> => {
      const hook = replay[key];
      return hook ? [[document, hook]] : [];
    },
  );

/**
 * Operations the queue replays without a `localFirst` opt-in, with what each
 * restates.
 */
export const FEATURE_REPLAY_PREPARATIONS: ByOperation<ReplayPreparer> = [
  ...declared('prepare'),
];

/** Batches whose refused rows become a write of their own. */
export const FEATURE_REFUSED_ROWS: ByOperation<RefusedRowsNarrower> = [
  ...declared('refusedRows'),
];

/** Replays whose answer may name a stack merged since they were queued. */
export const FEATURE_MERGE_REPORTERS: ByOperation<ReplayReconciler> = [
  ...declared('mergeReporter'),
  [CreateMealPlanItemDocument, reconcileCreateMealPlanItemReplay],
];

/** Also settles the receipt's lines, which a check-in's own answer does online. */
export const FEATURE_SETTLED_REPLAYS: ByOperation<ReplayReconciler> = [
  ...declared('settled'),
];

/**
 * Replays an earlier send already committed (`converged`): the state outside
 * the cache that the lost answer would have settled is settled as landed.
 */
export const FEATURE_CONVERGED_REPLAYS: ByOperation<ReplayReconciler> = [
  ...declared('converged'),
];

/**
 * Replays a `NotFoundError` makes moot: the entry dequeues as settled and the
 * handler removes the gone row, with no withdrawal toast. A removal the server
 * already applied answers `converged` as a success and never reaches here.
 */
export const FEATURE_GONE_REPLAYS: ByOperation<ReplayReconciler> = [
  ...declared('gone'),
  [MarkNotificationAsReadDocument, removeGoneNotification],
  [DeleteNotificationDocument, removeGoneNotification],
  [DeleteMealPlanItemDocument, settleGoneMealPlanItem],
  [DeleteMealPlanDocument, settleGoneMealPlan],
  [DeleteMealTemplateDocument, settleGoneMealTemplate],
];

const always = (): boolean => true;
const OVERWRITES_WHEN = {
  always,
  whenSet: (input: Record<string, unknown>): boolean =>
    input.quantity !== undefined || input.unit !== undefined,
};

/**
 * Writes that overwrite the quantity a merged create combined. Moved onto the
 * surviving entry they would replace amounts the person never saw, so they are
 * withdrawn as conflicts instead; a delta (a usage, a restock) is not listed.
 */
export const FEATURE_QUANTITY_OVERWRITES: ByOperation<
  (input: Record<string, unknown>) => boolean
> = [
  ...declared('overwritesQuantity').map(
    ([document, when]): readonly [
      DocumentNode,
      (input: Record<string, unknown>) => boolean,
    ] => [document, OVERWRITES_WHEN[when]],
  ),
  [ChangePantryItemUnitDocument, always],
];

/**
 * Feature queries whose root field answers with `Unit` rows, which the queue
 * evicts with the shared unit lookups when the unit vocabulary is refreshed.
 */
export const FEATURE_UNIT_QUERIES: readonly DocumentNode[] = [
  ConsumptionUnitsForPantryItemDocument,
  RestockUnitsForPantryItemDocument,
];
