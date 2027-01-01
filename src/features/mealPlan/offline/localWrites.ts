/**
 * What each meal plan and template write changes in the replica's rows. Their
 * answers land as rows, all but the meals a plan was copied with, which its
 * answer does not state.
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
  type MealPlanItemRow,
} from '#entities/mealPlan/mealPlanRows.generated';
import {
  MEAL_TEMPLATE_ITEM_TABLE,
  MEAL_TEMPLATE_ROW_TABLES,
  MEAL_TEMPLATE_TABLE,
  mealTemplateItemRows,
  type MealTemplateFields,
  type MealTemplateItemFields,
  type MealTemplateItemRow,
} from '#entities/mealPlan/mealTemplateRows.generated';
import {
  TemplateCategory,
  type CreateMealPlanInput,
  type CreateMealPlanItemInput,
  type CreateMealTemplateInput,
  type MealRefInput,
  type MealTemplateItemInput,
} from '#graphql/generated/schemaTypes';
import {
  entityFieldsMutator,
  type EntityFieldsInputs,
} from '#replica/entityFieldsMutator';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';
import {
  deleteRow,
  deleteWithChildren,
} from '#apollo/pendingWrites/rowRemovals';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { isRecord } from '#utils/isRecord';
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
import { leftOutReasonsIn } from './leftOutMeals';
import {
  reconcileCreateMealPlanItemReplay,
  settleGoneMealPlan,
  settleGoneMealPlanItem,
  settleGoneMealTemplate,
  settleGoneMealTemplateItem,
  tellLeftOutOfPlan,
  tellLeftOutOfTemplate,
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
  /** What it is copied from, a plan or a template, with each meal it is to hold. */
  copied?: {
    sourceId: string;
    meals: ReadonlyArray<CreateMealPlanItemInput & { id: string }>;
  };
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

/**
 * A plan, with every meal it is copied with. The answer states the plan and
 * the meals it was made without, so the others land beside it; a create that
 * had landed before says nothing of them, as they may have changed since.
 */
const createPlanRows: RowMutator<CreatePlanInputs> = {
  apply: (edit, { inputs }) => {
    const { creatorId, copied } = inputs;
    if (!creatorId || edit.read(MEAL_PLAN_TABLE, inputs.plan.id)) return;
    edit.put(MEAL_PLAN_TABLE, planRow({ ...inputs, creatorId }));
    for (const meal of copied?.meals ?? []) {
      edit.put(MEAL_PLAN_ITEM_TABLE, planItemRow(meal));
    }
  },
  commit: (server, { inputs: { copied } }, data) => {
    const payload: unknown = appliedPayload(data);
    if (!copied || !isRecord(payload) || payload.converged !== false) return [];
    const leftOut = leftOutReasonsIn(data);
    return copied.meals
      .filter(
        ({ id }) => !leftOut.has(id) && !server.read(MEAL_PLAN_ITEM_TABLE, id),
      )
      .map(meal => ({
        table: MEAL_PLAN_ITEM_TABLE.name,
        row: { ...planItemRow(meal) },
      }));
  },
};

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

/**
 * A write on a meal names the meal alone. It keeps its place among the writes
 * on its plan or template, so a copy of either holds what was changed before
 * it, and a change to a copied meal waits for the copy.
 */
type MealOf = { ofId?: string };
const withItsMeals = ({ inputs: { ofId } }: { inputs: MealOf }) => ofId;

const planMealFields: RowMutator<EntityFieldsInputs<MealPlanItemRow> & MealOf> =
  entityFieldsMutator(MEAL_PLAN_ROW_TABLES);
const templateMealFields: RowMutator<
  EntityFieldsInputs<MealTemplateItemRow> & MealOf
> = entityFieldsMutator(MEAL_TEMPLATE_ROW_TABLES);
const planMealRemoval: RowMutator<MealOf> = deleteRow(MEAL_PLAN_ITEM_TABLE);
const templateMealRemoval: RowMutator<MealOf> = deleteRow(
  MEAL_TEMPLATE_ITEM_TABLE,
);

export const createMealPlanWrite = defineRowWrite(CreateMealPlanDocument, {
  rows: createPlanRows,
  // Ahead of what is changed on its source from then on.
  orderedBy: ({ inputs: { copied } }) => copied?.sourceId,
  makes: ({ copied }) => copied?.meals.map(({ id }) => id) ?? [],
  settled: tellLeftOutOfPlan,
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
  { orderedBy: withItsMeals, rows: planMealFields },
);
export const deleteMealPlanItemWrite = defineRowWrite(
  DeleteMealPlanItemDocument,
  {
    orderedBy: withItsMeals,
    rows: planMealRemoval,
    gone: settleGoneMealPlanItem,
  },
);
export const createMealTemplateWrite = defineRowWrite(
  CreateMealTemplateDocument,
  { rows: createTemplateRows, settled: tellLeftOutOfTemplate },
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
  { orderedBy: withItsMeals, rows: templateMealFields },
);
export const deleteMealTemplateItemWrite = defineRowWrite(
  DeleteMealTemplateItemDocument,
  {
    orderedBy: withItsMeals,
    rows: templateMealRemoval,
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
