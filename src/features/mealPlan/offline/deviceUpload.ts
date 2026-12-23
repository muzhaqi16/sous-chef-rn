import {
  sendOf,
  uploadOf,
  type DeviceUploads,
  type UploadContext,
  type UploadedRowRef,
} from '#apollo/deviceUpload/deviceUploads';
import { heldMoneyInputOf } from '#entities/currency/moneyInput';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_TABLE,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_TABLE,
} from '#entities/mealPlan/mealTemplateRows.generated';
import { RECIPE_TABLE } from '#entities/recipe/recipeRows.generated';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateDocument,
  CreateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import type { MealRefInput } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';

const t = translateIn('mealPlan');

interface Meal {
  recipe: { id: string } | null;
  customMealName: string | null;
}

const mealOf = ({ recipe, customMealName }: Meal): MealRefInput =>
  recipe ? { recipeId: recipe.id } : { customMealName: customMealName ?? '' };

const recipeNeeded = ({ recipe }: Meal): UploadedRowRef[] =>
  recipe ? [{ table: 'recipe', id: recipe.id }] : [];

/** A meal by its recipe's name, else its own, else as one whose recipe was deleted shows. */
const mealLabel = (
  { recipe, customMealName }: Meal,
  { rowsOf }: UploadContext,
): string =>
  rowsOf(RECIPE_TABLE).find(({ id }) => id === recipe?.id)?.name ??
  customMealName ??
  t('mealPlanItem.recipeUnavailable');

/** Meal templates and plans, then their meals; a meal done stays done. */
export const MEAL_PLAN_DEVICE_UPLOADS = {
  meal_template: uploadOf(MEAL_TEMPLATE_TABLE, {
    kindKey: 'meal_template',
    leavesOut: {
      user: 'It is the account’s',
    },
    after: ['home'],
    sends: template => ({
      create: sendOf(CreateMealTemplateDocument, {
        input: {
          id: template.id,
          name: template.name,
          description: template.description,
          homeId: template.homeId,
          defaultServings: template.defaultServings,
          durationDays: template.durationDays,
          tags: template.tags,
          templateCategory: template.templateCategory,
        },
      }),
      details: [],
    }),
    needs: template =>
      template.homeId ? [{ table: 'home', id: template.homeId }] : [],
    label: template => template.name,
  }),
  meal_template_item: uploadOf(MEAL_TEMPLATE_ITEM_TABLE, {
    kindKey: 'meal_template_item',
    leavesOut: {},
    after: ['meal_template', 'recipe'],
    sends: meal => ({
      create: sendOf(CreateMealTemplateItemDocument, {
        input: {
          id: meal.id,
          templateId: meal.templateId,
          dayOffset: meal.dayOffset,
          mealType: meal.mealType,
          meal: mealOf(meal),
          notes: meal.notes,
          servings: meal.servings,
        },
      }),
      details: [],
    }),
    needs: meal => [
      { table: 'meal_template', id: meal.templateId },
      ...recipeNeeded(meal),
    ],
    label: (meal, context) => mealLabel(meal, context),
  }),
  meal_plan: uploadOf(MEAL_PLAN_TABLE, {
    kindKey: 'meal_plan',
    leavesOut: {
      createdBy: 'It is the account’s',
      user: 'It is the account’s',
      dietaryProfile: 'It is the account’s',
    },
    after: ['home'],
    sends: plan => ({
      create: sendOf(CreateMealPlanDocument, {
        input: {
          id: plan.id,
          name: plan.name,
          description: plan.description,
          homeId: plan.homeId,
          planType: plan.planType,
          startsOn: plan.startsOn,
          endsOn: plan.endsOn,
          servings: plan.planServings,
          budgetAmount: heldMoneyInputOf(plan.budgetAmount),
        },
      }),
      details: [],
    }),
    needs: plan => (plan.homeId ? [{ table: 'home', id: plan.homeId }] : []),
    label: plan => plan.name,
  }),
  meal_plan_item: uploadOf(MEAL_PLAN_ITEM_TABLE, {
    kindKey: 'meal_plan_item',
    leavesOut: {
      cookingLogId: 'The server logs a cook',
    },
    after: ['meal_plan', 'recipe'],
    sends: meal => ({
      create: sendOf(CreateMealPlanItemDocument, {
        input: {
          id: meal.id,
          mealPlanId: meal.mealPlanId,
          plannedOn: meal.plannedOn,
          mealType: meal.mealType,
          meal: mealOf(meal),
          notes: meal.notes,
          servings: meal.servings,
          calories: meal.calories,
        },
      }),
      details: meal.isCompleted
        ? [
            // The phone already took what the cook used: the pantry isn't drawn again.
            sendOf(UpdateMealPlanItemDocument, {
              input: {
                id: meal.id,
                version: NEW_ROW_VERSION,
                isCompleted: true,
                completedAt: meal.completedAt,
                shouldDeductFromPantry: false,
              },
            }),
          ]
        : [],
    }),
    needs: meal => [
      { table: 'meal_plan', id: meal.mealPlanId },
      ...recipeNeeded(meal),
    ],
    label: (meal, context) => mealLabel(meal, context),
  }),
} satisfies DeviceUploads;
