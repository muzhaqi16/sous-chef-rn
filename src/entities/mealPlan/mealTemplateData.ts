import { heldReplica } from '#replica/heldReplica';
import { mapRows, NO_MAPPED_ROWS, type MappedRows } from '#replica/mapRows';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow, useRow } from '#replica/useRow';
import type { MealTemplate, TemplateMeal } from './domain/mealTemplate';
import { readFeedAgain } from '#hooks/data/feedState';
import { MEAL_TEMPLATE_KIND, useHeldRoots, useOutOfReach } from './heldScopes';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_TABLE,
  type MealTemplateItemRow,
  type MealTemplateRow,
} from './mealTemplateRows.generated';
import { readTemplateMeals, readTemplates } from './templateReads';

const toMealTemplate = (row: MealTemplateRow): MealTemplate => ({
  id: row.id,
  name: row.name,
  description: row.description,
  templateCategory: row.templateCategory,
  durationDays: row.durationDays,
  servings: row.defaultServings,
  homeId: row.homeId,
  ownerId: row.user.id,
  tags: row.tags,
});

const toTemplateMeal = (row: MealTemplateItemRow): TemplateMeal => ({
  id: row.id,
  dayOffset: row.dayOffset,
  mealType: row.mealType,
  recipe: row.recipe ? { id: row.recipe.id } : null,
  customMealName: row.customMealName,
  servings: row.servings,
  notes: row.notes,
});

const readHeldTemplates = (
  store: RowStore,
  previous: MappedRows<MealTemplate> | undefined,
): MappedRows<MealTemplate> =>
  mapRows(readTemplates(store), previous, toMealTemplate);

/**
 * The person's meal templates the device holds, by name; undefined until it
 * holds every template the person reaches.
 */
export function useHeldMealTemplates(options: {
  active: boolean;
  offline: boolean;
}) {
  const { rows, loading, refetch } = useHeldRoots(
    [MEAL_TEMPLATE_TABLE.name, MEAL_TEMPLATE_ITEM_TABLE.name],
    MEAL_TEMPLATE_KIND,
    readHeldTemplates,
    options,
  );
  return { templates: rows?.values, loading, refetch };
}

/**
 * One template the device holds, live; null until it holds all of it. Not
 * found once the person's reach is read and leaves it out.
 */
export function useHeldMealTemplate(id: string | null) {
  const row = useRow(MEAL_TEMPLATE_TABLE, id);
  const notFound = useOutOfReach(MEAL_TEMPLATE_KIND, id, row !== null);
  return {
    template: row ? toMealTemplate(row) : null,
    notFound,
    refetch: readFeedAgain,
  };
}

/** A template's meals the device holds, live, by day. */
export function useTemplateMeals(
  templateId: string | null,
): readonly TemplateMeal[] {
  return useTableRead<MappedRows<TemplateMeal>>(
    templateId ? heldReplica() : null,
    MEAL_TEMPLATE_ITEM_TABLE.name,
    `templateMeals:${templateId ?? ''}`,
    (store, previous) =>
      templateId
        ? mapRows(
            readTemplateMeals(store, templateId),
            previous,
            toTemplateMeal,
          )
        : NO_MAPPED_ROWS,
    NO_MAPPED_ROWS,
  ).values;
}

/**
 * A template and its meals as the device holds them now, outside React; null
 * when it does not hold the template.
 */
export function heldTemplateNow(id: string): {
  readonly template: MealTemplate;
  readonly meals: readonly TemplateMeal[];
} | null {
  const store = heldReplica();
  const row = heldRow(MEAL_TEMPLATE_TABLE, id);
  return store && row
    ? {
        template: toMealTemplate(row),
        meals: readTemplateMeals(store, id).map(toTemplateMeal),
      }
    : null;
}
