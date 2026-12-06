import { eq } from 'drizzle-orm';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
  mealPlanItemRows,
  mealPlanRows,
} from '#entities/mealPlan/mealPlanRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';

const homeHasPlannedMeal = (store: RowStore, homeId: string): boolean =>
  !!rowDb(store)
    .select({ id: mealPlanItemRows.id })
    .from(mealPlanItemRows)
    .innerJoin(mealPlanRows, eq(mealPlanRows.id, mealPlanItemRows.mealPlanId))
    .where(eq(mealPlanRows.homeId, homeId))
    .limit(1)
    .get();

/** Whether one of the home's plans holds a meal, live. */
export const useHomeHasPlannedMeal = (homeId: string | null): boolean =>
  useTableRead(
    homeId ? heldReplica() : null,
    [MEAL_PLAN_TABLE.name, MEAL_PLAN_ITEM_TABLE.name],
    `planned-in:${homeId ?? ''}`,
    open => (homeId ? homeHasPlannedMeal(open, homeId) : false),
    false,
  );
