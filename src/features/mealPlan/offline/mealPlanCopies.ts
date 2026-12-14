/**
 * Copies the device makes from what it holds: a plan onto new dates, a plan
 * laid from a template, a template cut from a plan and a template's copy.
 * Each is a create plus one per meal (a template's meals ride in its create),
 * every row minted here, so a replay converges on the copy.
 */
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { heldPlanNow } from '#entities/mealPlan/mealPlanData';
import { heldTemplateNow } from '#entities/mealPlan/mealTemplateData';
import {
  duplicatePlan,
  type DerivedPlan,
} from '#features/mealPlan/utils/duplicatePlan';
import {
  duplicateTemplate,
  type DerivedTemplate,
} from '#features/mealPlan/utils/duplicateTemplate';
import {
  planFromTemplate,
  type PlanLaying,
} from '#features/mealPlan/utils/planFromTemplate';
import {
  templateFromPlan,
  type TemplateCut,
} from '#features/mealPlan/utils/templateFromPlan';
import {
  useCreateMealPlan,
  useCreateMealTemplate,
  useCreatePlannedMeal,
} from './mealPlanCreates';

/** A copy made: its id, the meals it carries and those left out of it. */
interface Made {
  readonly status: 'made';
  readonly id: string;
  readonly copied: number;
  /** Meals naming neither a recipe nor themselves, which nothing can send. */
  readonly skipped: number;
}

/** `unheld`: the device holds nothing to copy. `failed`: the create was refused, and said so. */
type NotMade = { readonly status: 'unheld' } | { readonly status: 'failed' };

export type TemplateCopy = Made | NotMade;

export type PlanCopy =
  | (Made & {
      /** The first meal that did not land: the plan stands, so it is reported in place of the success. */
      readonly failedMeal: SettledFailure | null;
    })
  | NotMade;

/** What a plan's copy onto new dates states beside it. */
export interface PlanDates {
  readonly name: string;
  /** The copy's first and last day, as `LocalDate` keys. */
  readonly startDate: string;
  readonly endDate: string;
}

const UNHELD: NotMade = { status: 'unheld' };

export function useMealPlanCopies() {
  const { createMealPlan, creating } = useCreateMealPlan();
  const { createMeal, creating: addingMeals } = useCreatePlannedMeal();
  const { createTemplate, creating: creatingTemplate } =
    useCreateMealTemplate();

  const sendPlan = async ({
    plan,
    meals,
    skipped,
  }: DerivedPlan): Promise<PlanCopy> => {
    const created = await createMealPlan(plan);
    if (created.status === 'failed') return { status: 'failed' };

    let failedMeal: SettledFailure | null = null;
    for (const meal of meals) {
      const failure = await createMeal(meal, 'none');
      failedMeal = failedMeal ?? failure;
    }
    return {
      status: 'made',
      id: plan.id,
      copied: meals.length,
      skipped: skipped.length,
      failedMeal,
    };
  };

  const sendTemplate = async ({
    template,
    skipped,
  }: DerivedTemplate): Promise<TemplateCopy> =>
    (await createTemplate(template))
      ? {
          status: 'made',
          id: template.id,
          copied: template.meals.length,
          skipped: skipped.length,
        }
      : { status: 'failed' };

  /** A plan onto new dates of the same length, as the server copies one. */
  const copyPlan = async (
    planId: string,
    dates: PlanDates,
  ): Promise<PlanCopy | { readonly status: 'duration-differs' }> => {
    const source = heldPlanNow(planId);
    if (!source) return UNHELD;
    const derived = duplicatePlan(source, {
      newName: dates.name,
      newStartDate: dates.startDate,
      newEndDate: dates.endDate,
    });
    if (derived === 'duration-differs') return { status: derived };
    return sendPlan(derived);
  };

  /** A week's plan with the template's meals from `startDate`. */
  const layTemplate = async (
    templateId: string,
    laying: PlanLaying,
  ): Promise<PlanCopy> => {
    const source = heldTemplateNow(templateId);
    if (!source) return UNHELD;
    return sendPlan(
      planFromTemplate(source, { ...laying, planType: 'WEEKLY' }),
    );
  };

  /** A template with the plan's meals at their day offsets. */
  const cutTemplate = async (
    planId: string,
    cut: TemplateCut,
  ): Promise<TemplateCopy> => {
    const source = heldPlanNow(planId);
    if (!source) return UNHELD;
    return sendTemplate(templateFromPlan(source, cut));
  };

  const copyTemplate = async (
    templateId: string,
    name: string,
  ): Promise<TemplateCopy> => {
    const source = heldTemplateNow(templateId);
    if (!source) return UNHELD;
    return sendTemplate(duplicateTemplate(source, { newName: name }));
  };

  return {
    copyPlan,
    layTemplate,
    cutTemplate,
    copyTemplate,
    creatingPlan: creating || addingMeals,
    creatingTemplate,
  };
}
