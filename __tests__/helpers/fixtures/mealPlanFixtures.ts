import type {
  MealPlanItemRow,
  MealPlanRow,
} from '#entities/mealPlan/mealPlanRows.generated';
import type {
  MealTemplateItemRow,
  MealTemplateRow,
} from '#entities/mealPlan/mealTemplateRows.generated';
import {
  MealPlanType,
  MealType,
  SyncScopeKind,
  TemplateCategory,
} from '#graphql/generated/schemaTypes';
import { holdScopes, landListRows } from '#/test-utils/listRowSeed';
import { money } from './money';

const OWNER: MealPlanRow['user'] = { __typename: 'User', id: 'user-1' };

/** A recipe dinner on the plan's first day, as its row holds it. */
export const recipeDinner = (
  overrides: Partial<MealPlanItemRow> = {},
): MealPlanItemRow => ({
  id: 'mpi-1',
  version: 1,
  mealPlanId: 'plan-1',
  date: '2026-01-05',
  mealType: MealType.Dinner,
  servings: 2,
  notes: null,
  customMealName: null,
  recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
  calories: null,
  completedAt: null,
  cookingLogId: null,
  isCompleted: false,
  ...overrides,
});

/** A meal named by itself, with no recipe or servings, on the plan's third day. */
export const leftoversLunch = (
  overrides: Partial<MealPlanItemRow> = {},
): MealPlanItemRow => ({
  ...recipeDinner(),
  id: 'mpi-2',
  date: '2026-01-07',
  mealType: MealType.Lunch,
  servings: null,
  customMealName: 'Leftovers',
  recipe: null,
  ...overrides,
});

/** A week's plan, as its row holds it. */
export const planRow = (overrides: Partial<MealPlanRow> = {}): MealPlanRow => ({
  id: 'plan-1',
  version: 1,
  name: 'This week',
  description: 'A week of food',
  planType: MealPlanType.Weekly,
  planServings: 4,
  budgetAmount: money(90),
  homeId: 'home-1',
  startDate: '2026-01-05',
  endDate: '2026-01-11',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  createdBy: OWNER,
  dietaryProfile: null,
  user: OWNER,
  ...overrides,
});

/** A plan with every meal, as a copy, template cut or derive reads it. */
export type PlanSource = MealPlanRow & {
  servings: number;
  mealPlanItems: MealPlanItemRow[];
};

/** A week's plan with every meal, as a copy, template cut or derive reads it. */
export const planSource = (overrides: Partial<PlanSource> = {}): PlanSource => {
  const plan = planRow(overrides);
  return {
    ...plan,
    servings: overrides.servings ?? plan.planServings,
    mealPlanItems: overrides.mealPlanItems ?? [
      recipeDinner(),
      leftoversLunch(),
    ],
  };
};

/** A template's meal on its first day, as its row holds it. */
export const templateDinner = (
  overrides: Partial<MealTemplateItemRow> = {},
): MealTemplateItemRow => ({
  id: 'mti-1',
  version: 1,
  templateId: 'template-1',
  dayOffset: 0,
  mealType: MealType.Dinner,
  servings: 2,
  notes: null,
  customMealName: null,
  recipe: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
  ...overrides,
});

/** A week's template, as its row holds it. */
export const templateRow = (
  overrides: Partial<MealTemplateRow> = {},
): MealTemplateRow => ({
  id: 'template-1',
  version: 1,
  name: 'Weeknights',
  description: null,
  category: TemplateCategory.Weekly,
  tags: [],
  durationDays: 7,
  defaultServings: 2,
  homeId: null,
  user: OWNER,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

/**
 * Plans and their meals land in the replica the suite opened, and the feed has
 * read every plan the person reaches: these are the whole of them.
 */
export function landPlans(
  plans: readonly MealPlanRow[],
  meals: readonly MealPlanItemRow[] = [],
): void {
  landListRows([
    ...plans.map(row => ({ table: 'meal_plan', row: { ...row } })),
    ...meals.map(row => ({ table: 'meal_plan_item', row: { ...row } })),
  ]);
  holdScopes(
    SyncScopeKind.MealPlan,
    plans.map(plan => plan.id),
  );
}

/** Templates and their meals land as `landPlans` lands plans. */
export function landTemplates(
  templates: readonly MealTemplateRow[],
  meals: readonly MealTemplateItemRow[] = [],
): void {
  landListRows([
    ...templates.map(row => ({ table: 'meal_template', row: { ...row } })),
    ...meals.map(row => ({ table: 'meal_template_item', row: { ...row } })),
  ]);
  holdScopes(
    SyncScopeKind.MealTemplate,
    templates.map(template => template.id),
  );
}

/** `plan` and its meals land, as the feed holds a plan the person reaches. */
export const landPlanSource = (plan: PlanSource = planSource()): void => {
  const { mealPlanItems, servings, ...row } = plan;
  landPlans([{ ...row, planServings: servings }], mealPlanItems);
};
