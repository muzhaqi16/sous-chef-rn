/**
 * What each meal plan and template write changes in the replica's rows. Their
 * answers land as rows, so none has a `commit`.
 */
import { and, eq } from 'drizzle-orm';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  MEAL_PLAN_ITEM_TABLE,
  MEAL_PLAN_ROW_TABLES,
  MEAL_PLAN_TABLE,
  mealPlanItemRows,
  type MealPlanFields,
  type MealPlanItemFields,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_ROW_TABLES,
  MEAL_TEMPLATE_TABLE,
  mealTemplateItemRows,
  type MealTemplateFields,
  type MealTemplateItemFields,
} from '#entities/mealPlan/mealTemplateRows.generated';
import {
  TemplateCategory,
  type CreateMealPlanInput,
  type CreateMealPlanItemInput,
  type CreateMealTemplateInput,
  type MealRefInput,
  type MealTemplateItemInput,
} from '#graphql/generated/schemaTypes';
import { entityFieldsMutator } from '#replica/entityFieldsMutator';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
import {
  deleteRow,
  deleteWithChildren,
} from '#apollo/pendingWrites/rowRemovals';
import type { RowMutator, RowRead } from '#replica/rowWrites';
import {
  CreateMealPlanDocument,
  CreateMealPlanItemDocument,
  DeleteMealPlanDocument,
  DeleteMealPlanItemDocument,
  UpdateMealPlanDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import {
  CreateMealTemplateDocument,
  CreateMealTemplateItemDocument,
  DeleteMealTemplateDocument,
  DeleteMealTemplateItemDocument,
  UpdateMealTemplateDocument,
  UpdateMealTemplateItemDocument,
} from '#features/mealPlan/graphql/mealTemplate.generated';
import {
  reconcileCreateMealPlanItemReplay,
  settleGoneMealPlan,
  settleGoneMealPlanItem,
  settleGoneMealTemplate,
  settleGoneMealTemplateItem,
} from './replayReconcilers';

/** A meal's recipe as its row names it; the recipe's own version arrives with the answer. */
export const recipeOf = (meal: MealRefInput): MealPlanItemFields['recipe'] =>
  meal.recipeId
    ? { __typename: 'Recipe', id: meal.recipeId, version: 0 }
    : null;

export type CreatePlanInputs = {
  plan: CreateMealPlanInput & { id: string };
  /** Absent with no auth identity: nobody would own the plan, so none is shown. */
  creatorId?: string;
  now: string;
};

/** A plan a create makes, whole: its creator owns it. */
const planRow = ({
  plan,
  creatorId,
  now,
}: CreatePlanInputs & { creatorId: string }): MealPlanFields => {
  const creator: MealPlanFields['user'] = { __typename: 'User', id: creatorId };
  return {
    id: plan.id,
    version: NEW_ROW_VERSION,
    name: plan.name,
    description: plan.description ?? null,
    planType: plan.planType,
    startsOn: plan.startsOn,
    endsOn: plan.endsOn,
    planServings: plan.servings ?? 2,
    budgetAmount: plan.budgetAmount
      ? { __typename: 'CurrencyAmount', ...plan.budgetAmount }
      : null,
    homeId: plan.homeId ?? null,
    dietaryProfile: plan.dietaryProfileId
      ? { __typename: 'DietaryProfile', id: plan.dietaryProfileId }
      : null,
    user: creator,
    createdBy: creator,
    createdAt: now,
    updatedAt: now,
  };
};

const createPlanRows: RowMutator<CreatePlanInputs> = {
  apply: (edit, { inputs }) => {
    const { creatorId } = inputs;
    if (!creatorId || edit.read(MEAL_PLAN_TABLE, inputs.plan.id)) return;
    edit.put(MEAL_PLAN_TABLE, planRow({ ...inputs, creatorId }));
  },
};

export type CreatePlanItemInputs = { item: CreateMealPlanItemInput };

/** A meal a create makes, whole, on its plan. */
const planItemRow = (
  item: CreateMealPlanItemInput & { id: string },
): MealPlanItemFields => ({
  id: item.id,
  version: NEW_ROW_VERSION,
  mealPlanId: item.mealPlanId,
  plannedOn: item.plannedOn,
  mealType: item.mealType,
  customMealName: item.meal.customMealName ?? null,
  recipe: recipeOf(item.meal),
  servings: item.servings ?? null,
  calories: item.calories ?? null,
  notes: item.notes ?? null,
  isCompleted: false,
  completedAt: null,
  cookingLogId: null,
});

/** Whether the plan holds the recipe on that day and meal; a custom meal may repeat. */
const isRecipePlanned = (
  read: RowRead,
  {
    mealPlanId,
    plannedOn,
    mealType,
    meal: { recipeId },
  }: CreateMealPlanItemInput,
): boolean =>
  !!recipeId &&
  read
    .select(
      mealPlanItemRows,
      and(
        eq(mealPlanItemRows.mealPlanId, mealPlanId),
        eq(mealPlanItemRows.plannedOn, plannedOn),
        eq(mealPlanItemRows.mealType, mealType),
      ),
    )
    .some(({ recipe }) => recipe?.id === recipeId);

const createPlanItemRows: RowMutator<CreatePlanItemInputs> = {
  apply: (edit, { inputs: { item } }) => {
    const { id } = item;
    // Only an input carrying its minted id is shown.
    if (!id || edit.read(MEAL_PLAN_ITEM_TABLE, id)) return;
    // The server answers a repeated recipe as the meal already planned.
    if (isRecipePlanned(edit, item)) return;
    edit.put(MEAL_PLAN_ITEM_TABLE, planItemRow({ ...item, id }));
  },
};

/** A template's meal a create makes, whole. */
const templateItemRow = (
  templateId: string,
  item: MealTemplateItemInput & { id: string },
): MealTemplateItemFields => ({
  id: item.id,
  version: NEW_ROW_VERSION,
  templateId,
  dayOffset: item.dayOffset,
  mealType: item.mealType,
  customMealName: item.meal.customMealName ?? null,
  recipe: recipeOf(item.meal),
  servings: item.servings ?? null,
  notes: item.notes ?? null,
});

export type CreateTemplateInputs = {
  template: CreateMealTemplateInput & { id: string };
  /** Absent with no auth identity: nobody would own the template. */
  ownerId?: string;
  now: string;
};

const templateRow = ({
  template,
  ownerId,
  now,
}: CreateTemplateInputs & { ownerId: string }): MealTemplateFields => ({
  id: template.id,
  version: NEW_ROW_VERSION,
  name: template.name,
  description: template.description ?? null,
  templateCategory: template.templateCategory ?? TemplateCategory.Custom,
  durationDays: template.durationDays ?? 7,
  defaultServings: template.defaultServings ?? 4,
  tags: template.tags ?? [],
  homeId: template.homeId ?? null,
  user: { __typename: 'User', id: ownerId },
  createdAt: now,
  updatedAt: now,
});

/** A template and the meals it was created with (a template from a plan mints them). */
const createTemplateRows: RowMutator<CreateTemplateInputs> = {
  apply: (edit, { inputs }) => {
    const { ownerId, template } = inputs;
    if (!ownerId || edit.read(MEAL_TEMPLATE_TABLE, template.id)) return;
    edit.put(MEAL_TEMPLATE_TABLE, templateRow({ ...inputs, ownerId }));
    for (const { id, ...item } of template.items ?? []) {
      if (!id || edit.read(MEAL_TEMPLATE_ITEM_TABLE, id)) continue;
      edit.put(
        MEAL_TEMPLATE_ITEM_TABLE,
        templateItemRow(template.id, { ...item, id }),
      );
    }
  },
};

export type CreateTemplateItemInputs = {
  item: Omit<MealTemplateItemInput, 'id'> & { id: string; templateId: string };
};

const createTemplateItemRows: RowMutator<CreateTemplateItemInputs> = {
  apply: (edit, { inputs: { item } }) => {
    if (edit.read(MEAL_TEMPLATE_ITEM_TABLE, item.id)) return;
    edit.put(MEAL_TEMPLATE_ITEM_TABLE, templateItemRow(item.templateId, item));
  },
};

export const createMealPlanWrite = defineRowWrite(CreateMealPlanDocument, {
  rows: createPlanRows,
});
export const updateMealPlanWrite = defineRowWrite(UpdateMealPlanDocument, {
  rows: entityFieldsMutator(MEAL_PLAN_ROW_TABLES),
});
export const deleteMealPlanWrite = defineRowWrite(DeleteMealPlanDocument, {
  rows: deleteWithChildren(MEAL_PLAN_TABLE, MEAL_PLAN_ITEM_TABLE, (read, id) =>
    read
      .select(mealPlanItemRows, eq(mealPlanItemRows.mealPlanId, id))
      .map(meal => meal.id),
  ),
  gone: settleGoneMealPlan,
});
export const createMealPlanItemWrite = defineRowWrite(
  CreateMealPlanItemDocument,
  {
    rows: createPlanItemRows,
    // A meal the plan already held on that day, slot and recipe answers its own id.
    mergeReporter: reconcileCreateMealPlanItemReplay,
  },
);
export const updateMealPlanItemWrite = defineRowWrite(
  UpdateMealPlanItemDocument,
  { rows: entityFieldsMutator(MEAL_PLAN_ROW_TABLES) },
);
export const deleteMealPlanItemWrite = defineRowWrite(
  DeleteMealPlanItemDocument,
  { rows: deleteRow(MEAL_PLAN_ITEM_TABLE), gone: settleGoneMealPlanItem },
);
export const createMealTemplateWrite = defineRowWrite(
  CreateMealTemplateDocument,
  { rows: createTemplateRows },
);
export const updateMealTemplateWrite = defineRowWrite(
  UpdateMealTemplateDocument,
  { rows: entityFieldsMutator(MEAL_TEMPLATE_ROW_TABLES) },
);
export const deleteMealTemplateWrite = defineRowWrite(
  DeleteMealTemplateDocument,
  {
    rows: deleteWithChildren(
      MEAL_TEMPLATE_TABLE,
      MEAL_TEMPLATE_ITEM_TABLE,
      (read, id) =>
        read
          .select(mealTemplateItemRows, eq(mealTemplateItemRows.templateId, id))
          .map(meal => meal.id),
    ),
    gone: settleGoneMealTemplate,
  },
);
export const createMealTemplateItemWrite = defineRowWrite(
  CreateMealTemplateItemDocument,
  { rows: createTemplateItemRows },
);
export const updateMealTemplateItemWrite = defineRowWrite(
  UpdateMealTemplateItemDocument,
  { rows: entityFieldsMutator(MEAL_TEMPLATE_ROW_TABLES) },
);
export const deleteMealTemplateItemWrite = defineRowWrite(
  DeleteMealTemplateItemDocument,
  {
    rows: deleteRow(MEAL_TEMPLATE_ITEM_TABLE),
    gone: settleGoneMealTemplateItem,
  },
);

/** The plan and template writes, for the kernel's list. */
export const MEAL_PLAN_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createMealPlanWrite,
  updateMealPlanWrite,
  deleteMealPlanWrite,
  createMealPlanItemWrite,
  updateMealPlanItemWrite,
  deleteMealPlanItemWrite,
  createMealTemplateWrite,
  updateMealTemplateWrite,
  deleteMealTemplateWrite,
  createMealTemplateItemWrite,
  updateMealTemplateItemWrite,
  deleteMealTemplateItemWrite,
];
