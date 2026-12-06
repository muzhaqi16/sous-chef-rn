import { asc, desc } from 'drizzle-orm';
import { mapRows, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import type { MealPlan } from './domain/mealPlan';
import { MEAL_PLAN_KIND, useHeldRoots } from './heldScopes';
import {
  MEAL_PLAN_TABLE,
  mealPlanRows,
  type MealPlanRow,
} from './mealPlanRows.generated';

const toMealPlan = (row: MealPlanRow): MealPlan => ({
  id: row.id,
  name: row.name,
  description: row.description,
  planType: row.planType,
  startDate: row.startDate,
  endDate: row.endDate,
  homeId: row.homeId,
});

const readPlans = (
  store: RowStore,
  previous: MappedRows<MealPlan> | undefined,
): MappedRows<MealPlan> =>
  mapRows(
    rowDb(store)
      .select()
      .from(mealPlanRows)
      .orderBy(desc(mealPlanRows.startDate), asc(mealPlanRows.id))
      .all(),
    previous,
    toMealPlan,
  );

/**
 * The person's meal plans the device holds, newest first; undefined until it
 * holds every plan the person reaches.
 */
export function useHeldMealPlans(options: {
  active: boolean;
  offline: boolean;
}) {
  const { rows, loading, refetch } = useHeldRoots(
    MEAL_PLAN_TABLE.name,
    MEAL_PLAN_KIND,
    readPlans,
    options,
  );
  return { plans: rows?.values, loading, refetch };
}
