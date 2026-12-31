import { feedOnReplicaOnly, type RowFeedSpec } from '#apollo/feed/rowFeed';
import { MEAL_PLAN_ROW_TABLES } from '#entities/mealPlan/mealPlanRows.generated';
import { MEAL_TEMPLATE_ROW_TABLES } from '#entities/mealPlan/mealTemplateRows.generated';
import { MEAL_PLAN_TABLES } from '#entities/mealPlan/planReads';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { selectedMealPlanId, unselectMealPlan } from '#store/accessors';
import {
  MealPlanFeedChangesDocument,
  MealPlanFeedSnapshotDocument,
} from './mealPlanFeed.generated';
import {
  MealTemplateFeedChangesDocument,
  MealTemplateFeedSnapshotDocument,
} from './mealTemplateFeed.generated';
import { rowsOfMealPlan, rowsOfMealTemplate } from './replayReconcilers';
import { readTodaysPlan } from './todaysPlan';

/** The plans over the replica: a plan and its meals. */
export const MEAL_PLAN_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.MealPlan,
  tables: MEAL_PLAN_ROW_TABLES,
  changes: MealPlanFeedChangesDocument,
  snapshot: MealPlanFeedSnapshotDocument,
  rowsOf: rowsOfMealPlan,
  isOnScreen: id => selectedMealPlanId() === id,
  first: { tables: MEAL_PLAN_TABLES, read: readTodaysPlan },
  evicted: unselectMealPlan,
};

/** The templates over the replica: a template and its meals. */
const MEAL_TEMPLATE_ROWS: RowFeedSpec = {
  kind: SyncScopeKind.MealTemplate,
  tables: MEAL_TEMPLATE_ROW_TABLES,
  changes: MealTemplateFeedChangesDocument,
  snapshot: MealTemplateFeedSnapshotDocument,
  rowsOf: rowsOfMealTemplate,
  // No screen keeps a template selected.
  isOnScreen: () => false,
};

/** The plan feed, which only the replica holds. */
export const mealPlanFeedOnStore = feedOnReplicaOnly(MEAL_PLAN_ROWS);
/** The template feed, which only the replica holds. */
export const mealTemplateFeedOnStore = feedOnReplicaOnly(MEAL_TEMPLATE_ROWS);
