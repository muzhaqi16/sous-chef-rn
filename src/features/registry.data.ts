/**
 * Every feature's part in the write kernel: its local-first writes, and how
 * the queue restates and settles its replays. The kernel's registries key it
 * by operation (`localWriteRegistry`, `preparationRegistry`,
 * `replayRegistry`). Its own list, not a manifest field, for the reason
 * `registry.cache.ts` gives (`LAUNCH_PATH`, `eslint/boundaries.js`). Nothing here may
 * reach back into those registries: they import this at load.
 */
import type { DocumentNode } from 'graphql';
import type {
  BatchNarrower,
  ReplayFollowUp,
  ReplayReconciler,
} from '#apollo/offlineQueue/types';
import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import {
  DISMISSAL_ROW_WRITES,
  ENTRY_PHOTO_ROW_WRITES,
  LOCATION_ROW_WRITES,
  STORE_ROW_WRITES,
} from './catalog/offline/localWrites';
import { AUTH_ONLINE_WRITES } from './auth/offline/onlineWrites';
import { BARCODE_ONLINE_WRITES } from './barcode/offline/onlineWrites';
import { CATALOG_ONLINE_WRITES } from './catalog/offline/onlineWrites';
import { HOME_ONLINE_WRITES } from './home/offline/onlineWrites';
import { HOME_ROW_WRITES } from './home/offline/localWrites';
import { PROFILE_ONLINE_WRITES } from './profile/offline/onlineWrites';
import { RECEIPT_ONLINE_WRITES } from './receipts/offline/onlineWrites';
import { RECIPE_ONLINE_WRITES } from './recipes/offline/onlineWrites';
import { LIST_ONLINE_WRITES } from './shoppingList/offline/onlineWrites';
import { MEAL_PLAN_ROW_WRITES } from './mealPlan/offline/localWrites';
import { NOTIFICATION_ROW_WRITES } from './notifications/offline/localWrites';
import { PANTRY_ROW_WRITES } from './pantry/offline/localWrites';
import { PROFILE_ROW_WRITES } from './profile/offline/localWrites';
import { RECEIPT_ROW_WRITES } from './receipts/offline/localWrites';
import { RECIPE_ROW_WRITES } from './recipes/offline/localWrites';
import { LIST_ROW_WRITES } from './shoppingList/offline/localWrites';
import type {
  RegisteredRowWrite,
  ReplayHooks,
} from '#apollo/pendingWrites/defineRowWrite';
import type { OnlineWrite } from '#apollo/pendingWrites/defineOnlineWrite';
import type { AllDeviceUploads } from '#apollo/deviceUpload/deviceUploads';
import { CATALOG_DEVICE_UPLOADS } from './catalog/offline/deviceUpload';
import { HOME_DEVICE_UPLOADS } from './home/offline/deviceUpload';
import { MEAL_PLAN_DEVICE_UPLOADS } from './mealPlan/offline/deviceUpload';
import { PANTRY_DEVICE_UPLOADS } from './pantry/offline/deviceUpload';
import { PROFILE_DEVICE_UPLOADS } from './profile/offline/deviceUpload';
import { RECIPE_DEVICE_UPLOADS } from './recipes/offline/deviceUpload';
import { SHOPPING_LIST_DEVICE_UPLOADS } from './shoppingList/offline/deviceUpload';

type ByOperation<T> = ReadonlyArray<readonly [DocumentNode, T]>;

/**
 * Each feature's replica writes, one declaration each (`defineRowWrite`): the
 * queue's settings, the rows it changes and how its replay settles.
 */
export const FEATURE_ROW_WRITES: readonly RegisteredRowWrite[] = [
  ...LOCATION_ROW_WRITES,
  ...STORE_ROW_WRITES,
  ...DISMISSAL_ROW_WRITES,
  ...ENTRY_PHOTO_ROW_WRITES,
  ...HOME_ROW_WRITES,
  ...RECEIPT_ROW_WRITES,
  ...RECIPE_ROW_WRITES,
  ...PROFILE_ROW_WRITES,
  ...PANTRY_ROW_WRITES,
  ...LIST_ROW_WRITES,
  ...MEAL_PLAN_ROW_WRITES,
  ...NOTIFICATION_ROW_WRITES,
];

/**
 * Each feature's writes only the server can decide, with why
 * (`defineOnlineWrite`). Every other write it sends is a row write above.
 */
export const FEATURE_ONLINE_WRITES: readonly OnlineWrite[] = [
  ...AUTH_ONLINE_WRITES,
  ...BARCODE_ONLINE_WRITES,
  ...CATALOG_ONLINE_WRITES,
  ...HOME_ONLINE_WRITES,
  ...PROFILE_ONLINE_WRITES,
  ...RECEIPT_ONLINE_WRITES,
  ...RECIPE_ONLINE_WRITES,
  ...LIST_ONLINE_WRITES,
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
export const FEATURE_REFUSED_ROWS: ByOperation<BatchNarrower> = [
  ...declared('refusedRows'),
];

/** Replays whose answer may leave some of what was asked to send. */
export const FEATURE_FOLLOW_UPS: ByOperation<ReplayFollowUp> = [
  ...declared('followUp'),
];

/** Replays whose answer may name a row merged since they were queued. */
export const FEATURE_MERGE_REPORTERS: ByOperation<ReplayReconciler> = [
  ...declared('mergeReporter'),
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
];

const OVERWRITES_WHEN = {
  always: (): boolean => true,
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
];

/** How each table the phone makes goes to an account, or why it doesn't. */
export const FEATURE_DEVICE_UPLOADS: AllDeviceUploads = {
  ...PROFILE_DEVICE_UPLOADS,
  ...HOME_DEVICE_UPLOADS,
  ...CATALOG_DEVICE_UPLOADS,
  ...PANTRY_DEVICE_UPLOADS,
  ...SHOPPING_LIST_DEVICE_UPLOADS,
  ...RECIPE_DEVICE_UPLOADS,
  ...MEAL_PLAN_DEVICE_UPLOADS,
};
