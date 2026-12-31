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
  templateId: plan.templateId,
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
});

/** A plan create as its caller acts on it; `failure` is what to show. */
export type MealPlanCreateOutcome =
  | { status: 'applied' | 'queued' }
  | { status: 'failed'; failure: SettledFailure };

interface CreateMealPlanOptions {
  /** `'none'` leaves the failure to the caller, e.g. to show on a form field. */
  present?: 'alert' | 'none';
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
    { present }: CreateMealPlanOptions = {},
  ): Promise<MealPlanCreateOutcome> => {
    const input = planInput(plan);
    const inputs: CreatePlanInputs = {
      plan: input,
      creatorId: user?.id,
      now: new Date().toISOString(),
    };

    const settled = await create.send({ input }, inputs, {
      settle: { ...(present && { present }) },
    });

    if (settled.failure) return { status: 'failed', failure: settled.failure };
    return { status: settled.status === 'queued' ? 'queued' : 'applied' };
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

/**
 * The one template create. Resolves its id once the template landed or is
 * queued, else null.
 */
export function useCreateMealTemplate() {
  const { t } = useTranslation('mealPlan');
  const user = useUser();
  const create = useLocalWrite(createMealTemplateWrite, {
    fallback: t('mealTemplateBuilder.failedToCreate'),
  });

  const createTemplate = async (
    template: NewMealTemplate,
  ): Promise<string | null> => {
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
    return settled.status === 'failed' ? null : input.id;
  };

  return { createTemplate, creating: create.sending };
}
