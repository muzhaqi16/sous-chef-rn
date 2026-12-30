/**
 * Meal plans and templates in the app's terms. A test states only what it
 * turns on: a plan is `user-1`'s own and made by them, in no home, a week
 * long, for four, with no description, budget or dietary profile; a meal is a
 * dinner on the plan's first day, named by itself, with no servings, calories
 * or note, not done. A template is `user-1`'s weekly one, in no home, a week
 * long, for four, with no description or tags; its meal is a dinner on its
 * first day, named by itself, with no servings or note. Every other field is
 * the server's.
 */
import type { Money } from '#domain/money';
import { statedMoney } from '../fixtures/money';
import type {
  MealPlanType,
  PlannedMeal,
  TemplateCategory,
} from '#entities/mealPlan/domain/mealPlan';
import type { TemplateMeal } from '#entities/mealPlan/domain/mealTemplate';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_TABLE,
} from '#entities/mealPlan/mealTemplateRows.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { reachOf, writeReach } from '#replica/localReplica';
import type { RowTable } from '#replica/rowTables';
import { heldRow } from '#replica/useRow';
import {
  landPlans,
  landTemplates,
  planRow,
  recipeDinner,
  templateDinner,
  templateRow,
} from '../fixtures/mealPlanFixtures';
import { holdScopes } from '../listRowSeed';
import type { Seed } from './seed';

export interface MealPlanSeed {
  id: string;
  name?: string;
  description?: string | null;
  planType?: MealPlanType;
  /** Its first and last day, as `LocalDate` keys. */
  startsOn?: string;
  endsOn?: string;
  /** The home it is shared in. */
  homeId?: string | null;
  /** How many a meal serves when it does not say. */
  servings?: number;
  ownerId?: string;
  /** Who made it; its owner unless stated. */
  creatorId?: string | null;
  createdAt?: string;
  budget?: Money | null;
  dietaryProfileId?: string | null;
  /** Its meals the device holds, each landed as the server's newer copy. */
  meals?: readonly PlannedMeal[];
}

/** The scopes of `kind` the device already reaches, so a seed adds to them. */
const reached = (kind: SyncScopeKind): readonly string[] => {
  const store = heldReplica();
  return [...((store && reachOf(store, kind)) ?? [])];
};

/** The server's copy after the one the device holds, or its first. */
const nextVersion = <TRow extends { version: number }>(
  table: RowTable<TRow, unknown>,
  id: string,
): number => (heldRow(table, id)?.version ?? 0) + 1;

/**
 * A plan the device holds whole, with the meals given, beside any other a test
 * seeds. Landed again, it is the server's newer copy, as an edit made on
 * another device reaches this one.
 */
export const aMealPlan = ({
  id,
  name = 'This week',
  description = null,
  planType = 'WEEKLY',
  startsOn = '2026-01-05',
  endsOn = '2026-01-11',
  homeId = null,
  servings = 4,
  ownerId = 'user-1',
  creatorId = ownerId,
  createdAt,
  budget = null,
  dietaryProfileId = null,
  meals = [],
}: MealPlanSeed): Seed => ({
  land() {
    const plans = reached(SyncScopeKind.MealPlan);
    landPlans(
      [
        planRow({
          id,
          version: nextVersion(MEAL_PLAN_TABLE, id),
          name,
          description,
          planType,
          startsOn,
          endsOn,
          homeId,
          planServings: servings,
          user: { __typename: 'User', id: ownerId },
          createdBy: creatorId ? { __typename: 'User', id: creatorId } : null,
          ...(createdAt !== undefined && { createdAt }),
          budgetAmount: statedMoney(budget),
          dietaryProfile: dietaryProfileId
            ? { __typename: 'DietaryProfile', id: dietaryProfileId }
            : null,
        }),
      ],
      meals.map(meal =>
        recipeDinner({
          ...meal,
          version: nextVersion(MEAL_PLAN_ITEM_TABLE, meal.id),
          mealPlanId: id,
          recipe: meal.recipe && {
            __typename: 'Recipe',
            version: 1,
            id: meal.recipe.id,
          },
        }),
      ),
    );
    holdScopes(SyncScopeKind.MealPlan, [...plans, id]);
  },
});

/** The device holds every plan the person reaches, and there are none. */
export const noMealPlans: Seed = {
  land() {
    landPlans([]);
  },
};

/** One more plan the person reaches, which the feed has not read yet. */
export const aPlanNotRead: Seed = {
  land() {
    const plans = reached(SyncScopeKind.MealPlan);
    heldReplica()?.transaction(tx =>
      writeReach(tx, SyncScopeKind.MealPlan, [...plans, 'plan-not-read']),
    );
  },
};

/** A meal on a plan, as the app reads it. */
export const aPlannedMeal = (
  meal: Pick<PlannedMeal, 'id'> & Partial<PlannedMeal>,
): PlannedMeal => ({
  plannedOn: '2026-01-05',
  mealType: 'DINNER',
  recipe: null,
  customMealName: 'Leftovers',
  servings: null,
  calories: null,
  notes: null,
  isCompleted: false,
  cookingLogId: null,
  ...meal,
});

export interface MealTemplateSeed {
  id: string;
  name?: string;
  description?: string | null;
  category?: TemplateCategory;
  durationDays?: number;
  /** How many a meal serves when it does not say. */
  servings?: number;
  /** The home it is shared in. */
  homeId?: string | null;
  ownerId?: string;
  tags?: readonly string[];
  /** Its meals the device holds, each landed as the server's newer copy. */
  meals?: readonly TemplateMeal[];
}

/**
 * A template the device holds whole, with the meals given, beside any other a
 * test seeds. Landed again, it is the server's newer copy.
 */
export const aMealTemplate = ({
  id,
  name = 'Weeknights',
  description = null,
  category = 'WEEKLY',
  durationDays = 7,
  servings = 4,
  homeId = null,
  ownerId = 'user-1',
  tags = [],
  meals = [],
}: MealTemplateSeed): Seed => ({
  land() {
    const templates = reached(SyncScopeKind.MealTemplate);
    landTemplates(
      [
        templateRow({
          id,
          version: nextVersion(MEAL_TEMPLATE_TABLE, id),
          name,
          description,
          templateCategory: category,
          durationDays,
          defaultServings: servings,
          homeId,
          user: { __typename: 'User', id: ownerId },
          tags: [...tags],
        }),
      ],
      meals.map(meal =>
        templateDinner({
          ...meal,
          version: nextVersion(MEAL_TEMPLATE_ITEM_TABLE, meal.id),
          templateId: id,
          recipe: meal.recipe && {
            __typename: 'Recipe',
            version: 1,
            id: meal.recipe.id,
          },
        }),
      ),
    );
    holdScopes(SyncScopeKind.MealTemplate, [...templates, id]);
  },
});

/** The device holds every template the person reaches, and there are none. */
export const noMealTemplates: Seed = {
  land() {
    landTemplates([]);
  },
};

/** A meal on a template, as the app reads it. */
export const aTemplateMeal = (
  meal: Pick<TemplateMeal, 'id'> & Partial<TemplateMeal>,
): TemplateMeal => ({
  dayOffset: 0,
  mealType: 'DINNER',
  recipe: null,
  customMealName: 'Leftovers',
  servings: null,
  notes: null,
  ...meal,
});
