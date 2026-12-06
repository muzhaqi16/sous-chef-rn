import { asc, eq, sql } from 'drizzle-orm';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import {
  mealTemplateItemRows,
  mealTemplateRows,
  type MealTemplateItemRow,
  type MealTemplateRow,
} from './mealTemplateRows.generated';

/** Every held template, by name. */
export const readTemplates = (store: RowStore): MealTemplateRow[] =>
  rowDb(store)
    .select()
    .from(mealTemplateRows)
    .orderBy(
      asc(sql`${mealTemplateRows.name} COLLATE NOCASE`),
      asc(mealTemplateRows.id),
    )
    .all();

export const readTemplate = (
  store: RowStore,
  id: string,
): MealTemplateRow | null =>
  rowDb(store)
    .select()
    .from(mealTemplateRows)
    .where(eq(mealTemplateRows.id, id))
    .get() ?? null;

/** A template's meals, by day, then meal of the day. */
export const readTemplateMeals = (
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
