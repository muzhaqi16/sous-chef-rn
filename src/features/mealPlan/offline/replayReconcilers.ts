/**
 * A meal replay the server answered with a row other than the one it named,
 * and deletes of rows the server does not have.
 */
import { heldUnder } from '#apollo/feed/rowFeed';
import { inputIdOf } from '#apollo/pendingWrites/inputId';
import type { ReplayReconcilerTable } from '#apollo/offlineQueue/types';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_TABLE,
} from '#entities/mealPlan/mealTemplateRows.generated';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import { extractMutationPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';

/**
 * A replayed recipe meal converges on the (plan, date, meal type, recipe) key,
 * so one added elsewhere returns under its own id, and queued writes follow it.
 */
export const reconcileCreateMealPlanItemReplay: ReplayReconcilerTable[string] =
  (_cache, variables, data, adopt) => {
    const input: unknown = variables.input;
    if (!isRecord(input) || typeof input.id !== 'string') return;
    const payload: unknown = extractMutationPayload(data);
    const item = isRecord(payload) ? payload.mealPlanItem : undefined;
    if (!isRecord(item) || typeof item.id !== 'string') return;
    if (item.id === input.id) return;
    // The surviving row's version: an edit queued behind the create stated the
    // minted row's, which the kept row is past.
    adopt?.({
      mintedId: input.id,
      survivingId: item.id,
      version: typeof item.version === 'number' ? item.version : undefined,
    });
  };

/** A plan's row and its meals', the server's copies a pending write shadows included. */
export const rowsOfMealPlan = (store: RowStore, id: string): RowKey[] => [
  { table: MEAL_PLAN_TABLE.name, id },
  ...heldUnder(store, MEAL_PLAN_ITEM_TABLE.name, 'mealPlanId', [id]),
];

/** A template's row and its meals', the same way. */
export const rowsOfMealTemplate = (store: RowStore, id: string): RowKey[] => [
  { table: MEAL_TEMPLATE_TABLE.name, id },
  ...heldUnder(store, MEAL_TEMPLATE_ITEM_TABLE.name, 'templateId', [id]),
];

/** A delete of a row the server does not have: the server's copies go too. */
const settleGone =
  (
    rowsOf: (store: RowStore, id: string) => RowKey[],
  ): ReplayReconcilerTable[string] =>
  (_cache, variables) => {
    const id = inputIdOf(variables);
    const store = heldReplica();
    if (!id || !store) return;
    heldReplicaWrites()?.applyServer({ removed: rowsOf(store, id) });
  };

export const settleGoneMealPlanItem = settleGone((_store, id) => [
  { table: MEAL_PLAN_ITEM_TABLE.name, id },
]);
/** Also a plan deleted for good before plans were kept, or never reached. */
export const settleGoneMealPlan = settleGone(rowsOfMealPlan);
export const settleGoneMealTemplate = settleGone(rowsOfMealTemplate);
export const settleGoneMealTemplateItem = settleGone((_store, id) => [
  { table: MEAL_TEMPLATE_ITEM_TABLE.name, id },
]);
