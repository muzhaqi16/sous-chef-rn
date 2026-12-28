import type { NewPlannedMeal } from '#entities/mealPlan/domain/mealPlan';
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

  const deleteItem = async (id: string) => {
    const settled = await removeItem.send({ input: { id } });
    return !settled.failure;
  };

  return {
    createItem,
    toggleCompleted,
    deleteItem,
    creating,
  };
}
