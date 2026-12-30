import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { holdsScope, type TableNames } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
  mealPlanItemRows,
  mealPlanRows,
  type MealPlanItemRow,
  type MealPlanRow,
} from './mealPlanRows.generated';

/** Every table a plan's rows are in. */
export const MEAL_PLAN_TABLES: TableNames = [
  MEAL_PLAN_TABLE.name,
  MEAL_PLAN_ITEM_TABLE.name,
];

// As the API picks between plans that start together.
const NEWEST_FIRST = [
  desc(mealPlanRows.startsOn),
  desc(mealPlanRows.createdAt),
  asc(mealPlanRows.id),
];

/** Every held plan, newest first. */
export const readPlans = (store: RowStore): MealPlanRow[] =>
  rowDb(store)
    .select()
    .from(mealPlanRows)
    .orderBy(...NEWEST_FIRST)
    .all();

/** The plan covering `day`, as the API picks it, of those held with every meal. */
export const readPlanCovering = (
  store: RowStore,
  day: string,
): MealPlanRow | null =>
  rowDb(store)
    .select()
    .from(mealPlanRows)
    .where(and(lte(mealPlanRows.startsOn, day), gte(mealPlanRows.endsOn, day)))
    .orderBy(...NEWEST_FIRST)
    .all()
    .find(({ id }) => holdsScope(store, id, MEAL_PLAN_TABLES)) ?? null;

/** A plan's meals as rows, by day, then meal of the day. */
export const readPlanMeals = (
  store: RowStore,
  planId: string,
): MealPlanItemRow[] =>
  rowDb(store)
    .select()
    .from(mealPlanItemRows)
    .where(eq(mealPlanItemRows.mealPlanId, planId))
    .orderBy(
      asc(mealPlanItemRows.plannedOn),
      asc(mealPlanItemRows.mealType),
      asc(mealPlanItemRows.id),
    )
    .all();
