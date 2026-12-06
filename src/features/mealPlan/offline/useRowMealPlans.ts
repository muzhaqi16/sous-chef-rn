import { eq } from 'drizzle-orm';
import { readPlanMeals } from '#entities/mealPlan/heldScopes';
import {
  MEAL_PLAN_ITEM_TABLE,
  mealPlanItemRows,
  mealPlanRows,
  type MealPlanItemRow,
  type MealPlanRow,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  mealTemplateItemRows,
  type MealTemplateItemRow,
  type MealTemplateRow,
} from '#entities/mealPlan/mealTemplateRows.generated';
import {
  readTemplate,
  readTemplateMeals,
} from '#entities/mealPlan/templateReads';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';

const NO_PLAN_MEALS: MealPlanItemRow[] = [];
const NO_TEMPLATE_MEALS: MealTemplateItemRow[] = [];

const readPlan = (store: RowStore, id: string): MealPlanRow | null =>
  rowDb(store)
    .select()
    .from(mealPlanRows)
    .where(eq(mealPlanRows.id, id))
    .get() ?? null;

const readPlanMeal = (store: RowStore, id: string): MealPlanItemRow | null =>
  rowDb(store)
    .select()
    .from(mealPlanItemRows)
    .where(eq(mealPlanItemRows.id, id))
    .get() ?? null;

/** A plan as the replica holds it now, outside React. */
export const heldMealPlan = (id: string): MealPlanRow | null => {
  const store = heldReplica();
  return store ? readPlan(store, id) : null;
};

/**
 * The lock a planned meal's row holds, live; null when it is not held. Recipes'
 * cook sends it with the meal it completes.
 */
export function usePlannedMealLock(id: string | null): number | null {
  return useTableRead(
    id ? heldReplica() : null,
    MEAL_PLAN_ITEM_TABLE.name,
    `lock:${id ?? ''}`,
    store => (id ? readPlanMeal(store, id)?.version ?? null : null),
    null,
  );
}

/** A plan's meal as the replica holds it now, outside React. */
export const heldPlanMeal = (id: string): MealPlanItemRow | null => {
  const store = heldReplica();
  return store ? readPlanMeal(store, id) : null;
};

/** A plan's meals as the replica holds them now, outside React. */
export const heldPlanMeals = (planId: string): MealPlanItemRow[] => {
  const store = heldReplica();
  return store ? readPlanMeals(store, planId) : NO_PLAN_MEALS;
};

/** A template as the replica holds it now, outside React. */
export const heldMealTemplate = (id: string): MealTemplateRow | null => {
  const store = heldReplica();
  return store ? readTemplate(store, id) : null;
};

/** A template's meal as the replica holds it now, outside React. */
export const heldTemplateMeal = (id: string): MealTemplateItemRow | null => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(mealTemplateItemRows)
        .where(eq(mealTemplateItemRows.id, id))
        .get() ?? null
    : null;
};

/** A template's meals as the replica holds them now, outside React. */
export const heldTemplateMeals = (
  templateId: string,
): MealTemplateItemRow[] => {
  const store = heldReplica();
  return store ? readTemplateMeals(store, templateId) : NO_TEMPLATE_MEALS;
};

/** A plan with every meal, as a copy or a template cut from it reads it; null when not held. */
export const heldPlanSource = (id: string) => {
  const plan = heldMealPlan(id);
  return plan
    ? { ...plan, servings: plan.planServings, mealPlanItems: heldPlanMeals(id) }
    : null;
};

/** A template with every meal, as a copy or a plan laid from it reads it; null when not held. */
export const heldTemplateSource = (id: string) => {
  const template = heldMealTemplate(id);
  return template ? { ...template, items: heldTemplateMeals(id) } : null;
};
