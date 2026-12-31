/**
 * Copies the device makes from what it holds: a plan onto new dates, a plan
 * laid from a template, a template cut from a plan and a template's copy, each
 * one create, whatever it holds; and a week of dinners the person accepted, a
 * create per plan and per dinner. Every row's id is known here, so a replay
 * converges on it.
 */
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { heldPlanNow } from '#entities/mealPlan/mealPlanData';
import { heldTemplateNow } from '#entities/mealPlan/mealTemplateData';
import type { AcceptedWeek } from '#features/mealPlan/domain/acceptedWeek';
import type { LeftOutMeal } from '#features/mealPlan/domain/leftOutMeal';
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
  readonly leftOut: readonly LeftOutMeal[];
}

/** `unheld`: the device holds nothing to copy. `failed`: the create was refused, and said so. */
type NotMade = { readonly status: 'unheld' } | { readonly status: 'failed' };

type Copy = Made | NotMade;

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

const UNHELD: NotMade = { status: 'unheld' };

/** A copy as made: `sent` meals, less those the server left out of it. */
const made = (
  id: string,
  sent: number,
  unsent: readonly LeftOutMeal[],
  refused: readonly LeftOutMeal[],
): Made => ({
  status: 'made',
  id,
  copied: sent - refused.length,
  leftOut: [...unsent, ...refused],
});

export function useMealPlanCopies() {
  const { createMealPlan, creating } = useCreateMealPlan();
  const { createMeal, creating: addingMeals } = useCreatePlannedMeal();
  const { createTemplate, creating: creatingTemplate } =
    useCreateMealTemplate();

  /** Sends each meal, the ones after a refusal too. */
  const sendMeals = async (
    meals: AcceptedWeek['meals'],
  ): Promise<SentMeals> => {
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
    source,
    meals,
    leftOut,
  }: DerivedPlan): Promise<Copy> => {
    const created = await createMealPlan(plan, { copied: { source, meals } });
    return created.status === 'failed'
      ? { status: 'failed' }
      : made(plan.id, meals.length, leftOut, created.leftOut);
  };

  const sendTemplate = async ({
    template,
    leftOut,
  }: DerivedTemplate): Promise<Copy> => {
    const created = await createTemplate(template);
    return created
      ? made(template.id, template.meals.length, leftOut, created.leftOut)
      : { status: 'failed' };
  };

  /** A plan of the same length from `startsOn`, a `LocalDate` key. */
  const copyPlan = async (
    planId: string,
    { name, startsOn }: { readonly name: string; readonly startsOn: string },
  ): Promise<Copy> => {
    const source = heldPlanNow(planId);
    if (!source) return UNHELD;
    return sendPlan(
      duplicatePlan(source, { newName: name, newStartDate: startsOn }),
    );
  };

  /** A week's plan with the template's meals from `startsOn`. */
  const layTemplate = async (
    templateId: string,
    laying: PlanLaying,
  ): Promise<Copy> => {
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
  ): Promise<Copy> => {
    const source = heldPlanNow(planId);
    if (!source) return UNHELD;
    return sendTemplate(templateFromPlan(source, cut));
  };

  const copyTemplate = async (
    templateId: string,
    name: string,
  ): Promise<Copy> => {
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
