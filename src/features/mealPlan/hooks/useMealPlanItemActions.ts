import { useCreateMealPlanItem } from './useCreateMealPlanItem';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { toastService } from '#services/toastService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation, type TranslationKey } from '#i18n';
import { keepDayInsidePlan } from '#utils/dateUtils';
import { deleteMealPlanItemWrite } from '#features/mealPlan/offline/localWrites';
import {
  usePlannedMealCompletion,
  type CookedMeal,
} from '#features/mealPlan/offline/mealPlanWrites';
import { heldMealPlan } from '#features/mealPlan/offline/useRowMealPlans';

/** A meal put on a plan: a recipe, or one named by hand. */
interface NewPlannedMeal {
  mealPlanId: string;
  meal: { recipeId: string } | { customMealName: string };
  mealType: MealType;
  /** Its day, as a `LocalDate` key. */
  date: string;
}

/** The server draws the pantry: queued, nothing is deducted yet. */
function completionToast(deducts: boolean, queued: boolean): TranslationKey {
  if (!deducts) return 'toasts.mealCompleted';
  return queued ? 'toasts.mealCompletedQueued' : 'toasts.mealCompletedDeducted';
}

export function useMealPlanItemActions() {
  const { t } = useTranslation();
  const { sendItem, creating } = useCreateMealPlanItem();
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
    date,
  }: NewPlannedMeal): Promise<boolean> => {
    const bounds = heldMealPlan(mealPlanId);
    const settled = await sendItem(
      {
        id: generateEntityId(),
        mealPlanId,
        meal,
        mealType,
        date: keepDayInsidePlan(date, bounds ?? undefined),
      },
      'toast',
    );
    return !settled.failure;
  };

  const toggleCompleted = async (
    id: string,
    cooked?: CookedMeal,
  ): Promise<boolean> => {
    const completion = await toggleCompletion(id, cooked);
    if (!completion) return false;
    if (completion.completed) {
      toastService.success(
        t(completionToast(completion.deducts, completion.queued)),
      );
    }
    return true;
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
