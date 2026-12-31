import type {
  NewPlannedMeal,
  PlacedMeal,
} from '#entities/mealPlan/domain/mealPlan';
import { heldMealNow } from '#entities/mealPlan/mealPlanData';
import { toastService } from '#services/toastService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation, type TranslationKey } from '#i18n';
import { keepDayInsidePlan } from '#utils/dateUtils';
import { deleteMealPlanItemWrite } from '#features/mealPlan/offline/localWrites';
import { useCreatePlannedMeal } from '#features/mealPlan/offline/mealPlanCreates';
import {
  usePlannedMealCompletion,
  type Completion,
  type CookedMeal,
} from '#features/mealPlan/offline/mealPlanWrites';
import { heldMealPlan } from '#features/mealPlan/offline/useRowMealPlans';
import { useMealRemoved } from '#features/mealPlan/hooks/useMealRemoved';
import { restatedPlannedMeal } from '#features/mealPlan/utils/mealReference';

/** The server draws the pantry: queued, nothing is deducted yet. */
function completionToast(
  deducts: boolean,
  queued: boolean,
): TranslationKey<'mealPlan'> {
  if (!deducts) return 'toasts.mealCompleted';
  return queued ? 'toasts.mealCompletedQueued' : 'toasts.mealCompletedDeducted';
}

export function useMealPlanItemActions() {
  const { t } = useTranslation('mealPlan');
  const { createMeal, creating } = useCreatePlannedMeal();
  const { toggleCompletion } = usePlannedMealCompletion();
  const { sayRemoved } = useMealRemoved();

  const removeItem = useLocalWrite(deleteMealPlanItemWrite, {
    fallback: t('mealTemplateBuilder.failedToRemoveItem'),
    removal: true,
    present: 'toast',
  });

  /** `true` once the meal landed or is queued; `false` when it was refused. */
  const createItem = async ({
    mealPlanId,
    meal,
    mealType,
    plannedOn: date,
  }: Pick<
    NewPlannedMeal,
    'mealPlanId' | 'meal' | 'mealType' | 'plannedOn'
  >): Promise<boolean> => {
    const plan = heldMealPlan(mealPlanId);
    const failure = await createMeal(
      {
        mealPlanId,
        meal,
        mealType,
        plannedOn: keepDayInsidePlan(date, plan),
      },
      'toast',
    );
    return !failure;
  };

  /** The completion or reopening that stands; null when it was refused. */
  const toggleCompleted = async (
    id: string,
    cooked?: CookedMeal,
  ): Promise<Completion | null> => {
    const completion = await toggleCompletion(id, cooked);
    if (completion?.completed) {
      toastService.success(
        t(completionToast(completion.deducts, completion.queued)),
      );
    }
    return completion;
  };

  // Completing a meal takes from the pantry, so one put back completed would
  // take from it twice: it is offered no Undo.
  const undoOf = (meal: PlacedMeal) => {
    const restated = meal.isCompleted ? null : restatedPlannedMeal(meal);
    if (!restated) return undefined;
    const { mealPlanId, plannedOn } = meal;
    return () => {
      void createMeal({ mealPlanId, plannedOn, ...restated }, 'toast');
    };
  };

  /** Resolves whether the meal is off its plan; says so, with Undo. */
  const deleteItem = async (id: string): Promise<boolean> => {
    const meal = heldMealNow(id);
    const settled = await removeItem.send(
      { input: { id } },
      { ofId: meal?.mealPlanId },
    );
    if (settled.failure) return false;
    if (meal) sayRemoved(meal, undoOf(meal));
    return true;
  };

  return {
    createItem,
    toggleCompleted,
    deleteItem,
    creating,
  };
}
