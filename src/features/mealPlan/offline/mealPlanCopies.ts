/**
 * Copies the device makes from what it holds: a plan onto new dates, a plan
 * laid from a template, a template cut from a plan and a template's copy; and
 * a week of dinners the person accepted. Each is a create plus one per meal (a
 * template's meals ride in its create), every row minted here, so a replay
 * converges on it.
 */
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { heldPlanNow } from '#entities/mealPlan/mealPlanData';
import { heldTemplateNow } from '#entities/mealPlan/mealTemplateData';
import type { AcceptedWeek } from '#features/mealPlan/domain/acceptedWeek';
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

export type TemplateCopy =
  | (Made & {
      /** Meals left out because another holds their day and meal type. */
      readonly crowdedOut: number;
    })
  | NotMade;

export type PlanCopy =
  | (Made & {
      /** The first meal that did not land: the plan stands, so it is reported in place of the success. */
      readonly failedMeal: SettledFailure | null;
    })
  | NotMade;

/** What became of a batch of meals. */
interface SentMeals {
  /** The meals that landed or are queued, by id. */
  readonly landed: readonly string[];
  /** The first refusal, which the plan stands without. */
  readonly failedMeal: SettledFailure | null;
}

/** An accepted week, or the refusal of its plan, which said so. */
export type WeekAdded =
  | ({ readonly status: 'added' } & SentMeals)
  | { readonly status: 'failed' };

/** What a plan's copy onto new dates states beside it. */
export interface PlanDates {
  readonly name: string;
  /** The copy's first and last day, as `LocalDate` keys. */
  readonly startsOn: string;
  readonly endsOn: string;
}

const UNHELD: NotMade = { status: 'unheld' };

export function useMealPlanCopies() {
  const { createMealPlan, creating } = useCreateMealPlan();
  const { createMeal, creating: addingMeals } = useCreatePlannedMeal();
  const { createTemplate, creating: creatingTemplate } =
    useCreateMealTemplate();

  /** Sends each meal, the ones after a refusal too. */
  const sendMeals = async (meals: DerivedPlan['meals']): Promise<SentMeals> => {
    const landed: string[] = [];
    let failedMeal: SettledFailure | null = null;
    for (const meal of meals) {
      const failure = await createMeal(meal, 'none');
      if (!failure) landed.push(meal.id);
      failedMeal = failedMeal ?? failure;
    }
    return { landed, failedMeal };
  };

  const sendPlan = async ({
    plan,
    meals,
    skipped,
  }: DerivedPlan): Promise<PlanCopy> => {
    const created = await createMealPlan(plan);
    if (created.status === 'failed') return { status: 'failed' };

    const { failedMeal } = await sendMeals(meals);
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
  }: DerivedTemplate): Promise<TemplateCopy> => {
    if (!(await createTemplate(template))) return { status: 'failed' };
    const crowdedOut = skipped.filter(
      ({ reason }) => reason === 'slot-taken',
    ).length;
    return {
      status: 'made',
      id: template.id,
      copied: template.meals.length,
      skipped: skipped.length - crowdedOut,
      crowdedOut,
    };
  };

  /** A plan onto new dates of the same length, as the server copies one. */
  const copyPlan = async (
    planId: string,
    dates: PlanDates,
  ): Promise<PlanCopy | { readonly status: 'duration-differs' }> => {
    const source = heldPlanNow(planId);
    if (!source) return UNHELD;
    const derived = duplicatePlan(source, {
      newName: dates.name,
      newStartDate: dates.startsOn,
      newEndDate: dates.endsOn,
    });
    if (derived === 'duration-differs') return { status: derived };
    return sendPlan(derived);
  };

  /** A week's plan with the template's meals from `startsOn`. */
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

  /** An accepted week: the plans it needs, then its dinners on theirs. */
  const addWeek = async ({
    newPlans,
    meals,
  }: AcceptedWeek): Promise<WeekAdded> => {
    for (const plan of newPlans) {
      const created = await createMealPlan(plan);
      if (created.status === 'failed') return { status: 'failed' };
    }
    return { status: 'added', ...(await sendMeals(meals)) };
  };

  return {
    copyPlan,
    layTemplate,
    addWeek,
    cutTemplate,
    copyTemplate,
    creatingPlan: creating || addingMeals,
    creatingTemplate,
  };
}
