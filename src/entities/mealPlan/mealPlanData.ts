import { moneyOf } from '#entities/currency/moneyData';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import type { DaySpan } from '#domain/dateKey';
import type { MealPlan, PlacedMeal, PlannedMeal } from './domain/mealPlan';
import { readFeedAgain } from '#hooks/data/feedState';
import { MEAL_PLAN_KIND, useHeldRoots, useOutOfReach } from './heldScopes';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
  mealPlanItemRows,
  mealPlanRows,
  type MealPlanItemRow,
  type MealPlanRow,
} from './mealPlanRows.generated';
import {
  MEAL_PLAN_TABLES,
  readPlanCovering,
  readPlanMeals,
  readPlans,
} from './planReads';

const toMealPlan = (row: MealPlanRow): MealPlan => ({
  id: row.id,
  name: row.name,
  description: row.description,
  planType: row.planType,
  startsOn: row.startsOn,
  endsOn: row.endsOn,
  homeId: row.homeId,
  servings: row.planServings,
  ownerId: row.user.id,
  creatorId: row.createdBy?.id ?? null,
  budget: row.budgetAmount && moneyOf(row.budgetAmount),
  dietaryProfileId: row.dietaryProfile?.id ?? null,
});

const toPlannedMeal = (row: MealPlanItemRow): PlannedMeal => ({
  id: row.id,
  plannedOn: row.plannedOn,
  mealType: row.mealType,
  recipe: row.recipe ? { id: row.recipe.id } : null,
  customMealName: row.customMealName,
  servings: row.servings,
  calories: row.calories,
  notes: row.notes,
  isCompleted: row.isCompleted,
  cookingLogId: row.cookingLogId,
});

const toPlacedMeal = (row: MealPlanItemRow): PlacedMeal => ({
  ...toPlannedMeal(row),
  mealPlanId: row.mealPlanId,
});

/**
 * The person's meal plans the device holds, newest first; undefined until it
 * holds every plan the person reaches.
 */
export function useHeldMealPlans(options: {
  active: boolean;
  offline: boolean;
}) {
  const { rows, loading, refetch } = useHeldRoots<MappedRows<MealPlan>>(
    MEAL_PLAN_TABLES,
    MEAL_PLAN_KIND,
    (store, previous) => mapRows(readPlans(store), previous, toMealPlan),
    options,
  );
  return { plans: rows?.values, loading, refetch };
}

/**
 * The plan covering `day` the device holds with every meal, live, whether or
 * not it holds the person's other plans; null for none, or for no day.
 */
export function useHeldPlanCovering(day: string | null): MealPlan | null {
  const row = useTableRead(
    day ? heldReplica() : null,
    MEAL_PLAN_TABLE.name,
    `planCovering:${day ?? ''}`,
    store => (day ? readPlanCovering(store, day) : null),
    null,
  );
  return row && toMealPlan(row);
}

/**
 * One plan the device holds, live; null until it holds all of it. Not found
 * once the person's reach is read and leaves it out.
 */
export function useHeldMealPlan(id: string | null) {
  const row = useRow(MEAL_PLAN_TABLE, id);
  const notFound = useOutOfReach(MEAL_PLAN_KIND, id, row !== null);
  return {
    plan: row ? toMealPlan(row) : null,
    notFound,
    refetch: readFeedAgain,
  };
}

/** A plan's meals the device holds, live, by day. */
export function usePlannedMeals(planId: string | null): readonly PlannedMeal[] {
  return useTableRead<MappedRows<PlannedMeal>>(
    planId ? heldReplica() : null,
    MEAL_PLAN_ITEM_TABLE.name,
    `plannedMeals:${planId ?? ''}`,
    (store, previous) =>
      planId
        ? mapRows(readPlanMeals(store, planId), previous, toPlannedMeal)
        : NO_MAPPED_ROWS,
    NO_MAPPED_ROWS,
  ).values;
}

/** The meals on these days, live, whichever of the held plans they are on. */
export function useMealsOnDays({
  startsOn,
  endsOn,
}: DaySpan): readonly PlacedMeal[] {
  return useTableRead<MappedRows<PlacedMeal>>(
    heldReplica(),
    MEAL_PLAN_ITEM_TABLE.name,
    `mealsOnDays:${startsOn}:${endsOn}`,
    (store, previous) =>
      mapRows(
        rowDb(store)
          .select()
          .from(mealPlanItemRows)
          .where(
            and(
              gte(mealPlanItemRows.plannedOn, startsOn),
              lte(mealPlanItemRows.plannedOn, endsOn),
            ),
          )
          .orderBy(asc(mealPlanItemRows.plannedOn), asc(mealPlanItemRows.id))
          .all(),
        previous,
        toPlacedMeal,
      ),
    NO_MAPPED_ROWS,
  ).values;
}

/**
 * A plan and its meals as the device holds them now, outside React; null when
 * it does not hold the plan.
 */
export function heldPlanNow(
  id: string,
): { readonly plan: MealPlan; readonly meals: readonly PlannedMeal[] } | null {
  const store = heldReplica();
  const row = heldRow(MEAL_PLAN_TABLE, id);
  return store && row
    ? {
        plan: toMealPlan(row),
        meals: readPlanMeals(store, id).map(toPlannedMeal),
      }
    : null;
}

/** A meal the device holds now, outside React; null when it holds none. */
export function heldMealNow(id: string): PlacedMeal | null {
  const row = heldRow(MEAL_PLAN_ITEM_TABLE, id);
  return row ? toPlacedMeal(row) : null;
}

/**
 * The last day each recipe is on a plan the device holds, outside React: the
 * latest of its meals, past or still to come, by recipe id.
 */
export function lastPlannedDaysNow(): ReadonlyMap<string, string> {
  const store = heldReplica();
  const days = new Map<string, string>();
  if (!store) return days;
  // The latest day of a recipe is written over its earlier ones.
  for (const { recipe, plannedOn } of rowDb(store)
    .select()
    .from(mealPlanItemRows)
    .orderBy(asc(mealPlanItemRows.plannedOn))
    .all()) {
    if (recipe) days.set(recipe.id, plannedOn);
  }
  return days;
}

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
