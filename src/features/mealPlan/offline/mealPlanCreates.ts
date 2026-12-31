/**
 * The plan, meal and template creates, from the app's values. A row with no
 * id is minted one here, so a replay converges on it.
 */
import { feedEngine } from '#apollo/feed/feedEngine';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import type {
  NewMealPlan,
  NewPlannedMeal,
} from '#entities/mealPlan/domain/mealPlan';
import type { NewMealTemplate } from '#entities/mealPlan/domain/mealTemplate';
import type { LeftOutMeal } from '#features/mealPlan/domain/leftOutMeal';
import type {
  CopiedMeal,
  DerivedPlan,
  MealSource,
} from '#features/mealPlan/utils/duplicatePlan';
import { namingOf } from '#features/mealPlan/utils/mealReference';
import {
  SyncScopeKind,
  type CreateMealPlanInput,
  type CreateMealPlanItemInput,
  type CreateMealTemplateInput,
} from '#graphql/generated/schemaTypes';
import { useTranslation } from '#i18n';
import { useUser } from '#store/useAppStore';
import { generateEntityId } from '#utils/generateEntityId';
import { currencyAmountInputOf } from '#entities/currency/moneyInput';
import {
  createMealPlanItemWrite,
  createMealPlanWrite,
  createMealTemplateWrite,
  type CreatePlanInputs,
  type CreatePlanItemInputs,
  type CreateTemplateInputs,
} from './localWrites';
import { leftOutIn } from './leftOutMeals';

const planInput = (
  plan: NewMealPlan,
): CreateMealPlanInput & { id: string } => ({
  id: plan.id ?? generateEntityId(),
  name: plan.name,
  description: plan.description,
  planType: plan.planType,
  startsOn: plan.startsOn,
  endsOn: plan.endsOn,
  servings: plan.servings,
  // Stated as an input: an answer's `__typename` is no input field.
  budgetAmount: plan.budget && currencyAmountInputOf(plan.budget),
  dietaryProfileId: plan.dietaryProfileId,
  homeId: plan.homeId,
});

const mealInput = (
  meal: NewPlannedMeal,
): CreateMealPlanItemInput & { id: string } => ({
  id: meal.id ?? generateEntityId(),
  mealPlanId: meal.mealPlanId,
  plannedOn: meal.plannedOn,
  mealType: meal.mealType,
  meal: meal.meal,
  servings: meal.servings,
  notes: meal.notes,
});

const copiedMealInput = ({ calories, ...meal }: CopiedMeal) => ({
  ...mealInput(meal),
  calories,
});

const sourceIdOf = (source: MealSource): string =>
  'mealPlanId' in source ? source.mealPlanId : source.templateId;

const templateInput = (
  template: NewMealTemplate,
): CreateMealTemplateInput & { id: string } => ({
  id: template.id ?? generateEntityId(),
  name: template.name,
  description: template.description,
  templateCategory: template.templateCategory,
  durationDays: template.durationDays,
  defaultServings: template.servings,
  tags: template.tags && [...template.tags],
  homeId: template.homeId,
  // Each meal carries its id, so the template is held with its meals.
  items: template.meals?.map(meal => ({
    id: meal.id ?? generateEntityId(),
    dayOffset: meal.dayOffset,
    mealType: meal.mealType,
    meal: meal.meal,
    servings: meal.servings,
    notes: meal.notes,
  })),
  // The template is made without a meal the server refuses, which is told.
  shouldSkipRefusedMeals: true,
});

/** A plan create as its caller acts on it; `failure` is what to show. */
export type MealPlanCreateOutcome =
  | {
      status: 'applied' | 'queued';
      /** Meals of its source the server made it without. */
      leftOut: LeftOutMeal[];
    }
  | { status: 'failed'; failure: SettledFailure };

interface CreateMealPlanOptions {
  /** `'none'` leaves the failure to the caller, e.g. to show on a form field. */
  present?: 'alert' | 'none';
  /** The plan or template whose meals it is made with, and those meals. */
  copied?: Pick<DerivedPlan, 'source' | 'meals'>;
}

export function useCreateMealPlan() {
  const user = useUser();
  const { t } = useTranslation('mealPlan');
  const create = useLocalWrite(createMealPlanWrite, {
    fallback: t('mealPlan.failedToCreate'),
    // Only a personal plan is refused for its dates.
    copy: {
      CONFLICT: { title: t('labels.error'), body: t('mealPlan.overlaps') },
    },
  });

  const createMealPlan = async (
    plan: NewMealPlan,
    { present, copied }: CreateMealPlanOptions = {},
  ): Promise<MealPlanCreateOutcome> => {
    const input = {
      ...planInput(plan),
      ...(copied && { copyMealsFrom: copied.source }),
    };
    const inputs: CreatePlanInputs = {
      plan: input,
      creatorId: user?.id,
      now: new Date().toISOString(),
      ...(copied && {
        copied: {
          sourceId: sourceIdOf(copied.source),
          meals: copied.meals.map(copiedMealInput),
        },
      }),
    };

    const settled = await create.send({ input }, inputs, {
      settle: { ...(present && { present }) },
    });

    if (settled.failure) return { status: 'failed', failure: settled.failure };
    if (settled.status === 'queued') return { status: 'queued', leftOut: [] };
    // The answer states no copied meal: they are read as the server made them.
    if (copied) feedEngine.refresh(SyncScopeKind.MealPlan, input.id);
    return {
      status: 'applied',
      leftOut: leftOutIn(settled.data, id => {
        const sent = copied?.meals.find(meal => meal.id === id);
        return sent && { mealType: sent.mealType, ...namingOf(sent.meal) };
      }),
    };
  };

  return { createMealPlan, creating: create.sending };
}

/**
 * The one meal create. A meal added alone shows its refusal; a batch reports
 * one for all. Resolves its failure, else null.
 */
export function useCreatePlannedMeal() {
  const { t } = useTranslation('mealPlan');
  const create = useLocalWrite(createMealPlanItemWrite, {
    fallback: t('mealTemplateBuilder.failedToAddItem'),
  });

  const createMeal = async (
    meal: NewPlannedMeal,
    present: 'toast' | 'none',
  ): Promise<SettledFailure | null> => {
    const item = mealInput(meal);
    const inputs: CreatePlanItemInputs = { item };
    const settled = await create.send({ input: item }, inputs, {
      settle: { present },
    });
    return settled.failure ?? null;
  };

  return { createMeal, creating: create.sending };
}

/** A template that landed or is queued, and the meals it was made without. */
interface TemplateCreated {
  readonly id: string;
  readonly leftOut: LeftOutMeal[];
}

/** The one template create. Resolves null when it was refused. */
export function useCreateMealTemplate() {
  const { t } = useTranslation('mealPlan');
  const user = useUser();
  const create = useLocalWrite(createMealTemplateWrite, {
    fallback: t('mealTemplateBuilder.failedToCreate'),
  });

  const createTemplate = async (
    template: NewMealTemplate,
  ): Promise<TemplateCreated | null> => {
    const input = templateInput(template);
    const inputs: CreateTemplateInputs = {
      template: input,
      ownerId: user?.id,
      now: new Date().toISOString(),
    };
    const settled = await create.send({ input }, inputs);
    // The answer states one page of the meals: past it, they are read in full.
    const answered = appliedPayload(settled.data)?.mealTemplate;
    if (answered?.itemsConnection.pageInfo.hasNextPage) {
      feedEngine.refresh(SyncScopeKind.MealTemplate, input.id);
    }
    if (settled.status === 'failed') return null;
    return {
      id: input.id,
      leftOut: leftOutIn(settled.data, id => {
        const sent = input.items?.find(item => item.id === id);
        return sent && { mealType: sent.mealType, ...namingOf(sent.meal) };
      }),
    };
  };

  return { createTemplate, creating: create.sending };
}
