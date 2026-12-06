import { asc, eq, sql } from 'drizzle-orm';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import {
  catchUp,
  MEAL_PLAN_KIND,
  MEAL_TEMPLATE_KIND,
  useHeldRoots,
} from '#entities/mealPlan/heldScopes';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
  mealPlanItemRows,
  mealPlanRows,
  type MealPlanItemRow,
  type MealPlanRow,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_TABLE,
  mealTemplateItemRows,
  mealTemplateRows,
  type MealTemplateItemRow,
  type MealTemplateRow,
} from '#entities/mealPlan/mealTemplateRows.generated';
import { REACH_TABLE, reachOf } from '#replica/localReplica';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useRowRead, useTableRead } from '#replica/useLiveRows';

const NO_PLAN_MEALS: MealPlanItemRow[] = [];
const NO_TEMPLATE_MEALS: MealTemplateItemRow[] = [];

const readPlan = (store: RowStore, id: string): MealPlanRow | null =>
  rowDb(store)
    .select()
    .from(mealPlanRows)
    .where(eq(mealPlanRows.id, id))
    .get() ?? null;

const readPlanMeals = (store: RowStore, planId: string): MealPlanItemRow[] =>
  rowDb(store)
    .select()
    .from(mealPlanItemRows)
    .where(eq(mealPlanItemRows.mealPlanId, planId))
    .orderBy(
      asc(mealPlanItemRows.date),
      asc(mealPlanItemRows.mealType),
      asc(mealPlanItemRows.id),
    )
    .all();

const readTemplates = (store: RowStore): MealTemplateRow[] =>
  rowDb(store)
    .select()
    .from(mealTemplateRows)
    .orderBy(
      asc(sql`${mealTemplateRows.name} COLLATE NOCASE`),
      asc(mealTemplateRows.id),
    )
    .all();

const readTemplate = (store: RowStore, id: string): MealTemplateRow | null =>
  rowDb(store)
    .select()
    .from(mealTemplateRows)
    .where(eq(mealTemplateRows.id, id))
    .get() ?? null;

const readTemplateMeals = (
  store: RowStore,
  templateId: string,
): MealTemplateItemRow[] =>
  rowDb(store)
    .select()
    .from(mealTemplateItemRows)
    .where(eq(mealTemplateItemRows.templateId, templateId))
    .orderBy(
      asc(mealTemplateItemRows.dayOffset),
      asc(mealTemplateItemRows.mealType),
      asc(mealTemplateItemRows.id),
    )
    .all();

/**
 * One root row and its children, live. Not found once the reach is read and
 * leaves it out, and no create of it waits to be sent.
 */
function useHeldScope<TRow, TChild>(
  id: string | null,
  {
    table,
    children,
    readRoot,
    readChildren,
    kind,
    none,
  }: {
    table: string;
    children: string;
    readRoot: (store: RowStore, id: string) => TRow | null;
    readChildren: (store: RowStore, parentId: string) => TChild[];
    kind: string;
    none: TChild[];
  },
) {
  const store = heldReplica();
  const row = useRowRead(store, table, id, readRoot, null);
  const items = useTableRead(
    store,
    children,
    `${children}:${id ?? ''}`,
    open => (id ? readChildren(open, id) : none),
    none,
  );
  const reach = useTableRead(
    store,
    REACH_TABLE,
    `${kind}-reach`,
    open => reachOf(open, kind),
    null,
  );
  const notFound =
    !!id &&
    !row &&
    reach !== null &&
    !reach.has(id) &&
    !queueStore.holdsCreateFor(id);
  return { row, items, notFound };
}

/** The person's meal templates from the replica, by name. */
export const useRowMealTemplates = (options: {
  active: boolean;
  offline: boolean;
}) => {
  const { rows, loading, refetch } = useHeldRoots(
    MEAL_TEMPLATE_TABLE.name,
    MEAL_TEMPLATE_KIND,
    readTemplates,
    options,
  );
  return { templates: rows, loading, refetch };
};

/** One plan and its meals by day. */
export function useRowMealPlan(planId: string | null) {
  const { row, items, notFound } = useHeldScope<MealPlanRow, MealPlanItemRow>(
    planId,
    {
      table: MEAL_PLAN_TABLE.name,
      children: MEAL_PLAN_ITEM_TABLE.name,
      readRoot: readPlan,
      readChildren: readPlanMeals,
      kind: MEAL_PLAN_KIND,
      none: NO_PLAN_MEALS,
    },
  );
  return { plan: row, meals: items, notFound, refetch: catchUp };
}

/** One template and its meals by day. */
export function useRowMealTemplate(templateId: string | null) {
  const { row, items, notFound } = useHeldScope<
    MealTemplateRow,
    MealTemplateItemRow
  >(templateId, {
    table: MEAL_TEMPLATE_TABLE.name,
    children: MEAL_TEMPLATE_ITEM_TABLE.name,
    readRoot: readTemplate,
    readChildren: readTemplateMeals,
    kind: MEAL_TEMPLATE_KIND,
    none: NO_TEMPLATE_MEALS,
  });
  return { template: row, meals: items, notFound, refetch: catchUp };
}

/** A plan as the replica holds it now, outside React. */
export const heldMealPlan = (id: string): MealPlanRow | null => {
  const store = heldReplica();
  return store ? readPlan(store, id) : null;
};

/** A plan's meal as the replica holds it now, outside React. */
export const heldPlanMeal = (id: string): MealPlanItemRow | null => {
  const store = heldReplica();
  return store
    ? rowDb(store)
        .select()
        .from(mealPlanItemRows)
        .where(eq(mealPlanItemRows.id, id))
        .get() ?? null
    : null;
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
