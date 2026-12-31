/**
 * A meal replay the server answered with a row other than the one it named,
 * deletes of rows the server does not have, and what a plan or template sent
 * from the queue was made without.
 */
import type { ApolloCache } from '@apollo/client';
import { recipeSummaryNow } from '#entities/recipe/recipeData';
import type { NamedMeal } from '#features/mealPlan/domain/leftOutMeal';
import { leftOutMealsText } from '#features/mealPlan/utils/leftOutMealsText';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { leftOutIn } from './leftOutMeals';
import { heldPlanMeal, heldTemplateMeal } from './useRowMealPlans';
import { heldUnder } from '#replica/heldRows';
import { settleGone, settleGoneRow } from '#apollo/pendingWrites/rowRemovals';
import type { ReplayReconcilerTable } from '#apollo/offlineQueue/types';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_TABLE,
} from '#entities/mealPlan/mealTemplateRows.generated';
import type { RowStore } from '#replica/rowStore';
import type { RowKey } from '#replica/rowWrites';
import { extractMutationPayload } from '#apollo/utils/mutationPayload';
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

const t = translateIn('mealPlan');

/**
 * Tells the person which meals a plan or template of theirs was made without,
 * as its queued create is answered: its rows still show them.
 */
const tellLeftOut =
  (mealOf: (id: string) => NamedMeal | null): ReplayReconcilerTable[string] =>
  (cache: ApolloCache, { input }, data) => {
    const leftOut = leftOutMealsText(
      leftOutIn(data, mealOf),
      id => recipeSummaryNow(cache, id).recipe?.name,
      t,
    );
    if (!leftOut) return;
    const name =
      isRecord(input) && typeof input.name === 'string' && input.name;
    toastService.info(name ? t('leftOutMeals.of', { name, leftOut }) : leftOut);
  };

export const tellLeftOutOfPlan = tellLeftOut(heldPlanMeal);
export const tellLeftOutOfTemplate = tellLeftOut(heldTemplateMeal);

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

export const settleGoneMealPlanItem = settleGoneRow(MEAL_PLAN_ITEM_TABLE);
/** Also a plan deleted for good before plans were kept, or never reached. */
export const settleGoneMealPlan = settleGone(rowsOfMealPlan);
export const settleGoneMealTemplate = settleGone(rowsOfMealTemplate);
export const settleGoneMealTemplateItem = settleGoneRow(
  MEAL_TEMPLATE_ITEM_TABLE,
);
