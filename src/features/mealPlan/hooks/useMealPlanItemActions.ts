import { useCreateMealPlanItem } from './useCreateMealPlanItem';
import type { CreateMealPlanItemInput } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { generateEntityId } from '#utils/generateEntityId';
import { useTranslation, type TranslationKey } from '#i18n';
import { keepDayInsidePlan } from '#utils/dateUtils';
import {
  deleteMealPlanItemWrite,
  updateMealPlanItemWrite,
} from '#features/mealPlan/offline/localWrites';
import {
  heldMealPlan,
  heldPlanMeal,
} from '#features/mealPlan/offline/useRowMealPlans';

/** The server draws the pantry: queued, nothing is deducted yet. */
function completionToast(deducts: boolean, queued: boolean): TranslationKey {
  if (!deducts) return 'toasts.mealCompleted';
  return queued ? 'toasts.mealCompletedQueued' : 'toasts.mealCompletedDeducted';
}

export function useMealPlanItemActions() {
  const { t } = useTranslation();
  const { sendItem, creating } = useCreateMealPlanItem();

  const updateItem = useLocalWrite(updateMealPlanItemWrite, {
    fallback: t('toasts.mealUpdateFailed'),
    present: 'toast',
  });

  const removeItem = useLocalWrite(deleteMealPlanItemWrite, {
    fallback: t('mealTemplateBuilder.failedToRemoveItem'),
    removal: true,
    present: 'toast',
  });

  /** `true` once the meal landed or is queued; `false` when it was refused. */
  const createItem = async (
    input: CreateMealPlanItemInput,
  ): Promise<boolean> => {
    const bounds = heldMealPlan(input.mealPlanId);
    const settled = await sendItem(
      {
        ...input,
        id: generateEntityId(),
        date: keepDayInsidePlan(input.date, bounds ?? undefined),
      },
      'toast',
    );
    return !settled.failure;
  };

  const toggleCompleted = async (
    id: string,
    options?: { deductFromPantry?: boolean; servings?: number; notes?: string },
  ): Promise<boolean> => {
    const item = heldPlanMeal(id);
    if (!item) {
      toastService.error(t('toasts.mealUpdateFailed'));
      return false;
    }

    const markingComplete = !item.isCompleted;
    const hasRecipe = !!item.recipe;
    const deductFromPantry = options?.deductFromPantry;
    const completedAt = markingComplete ? new Date().toISOString() : null;

    // No idempotencyKey: the write states the `version` it read and every
    // write steps it, so of two completions sent at one version one lands and
    // the other is a VERSION_CONFLICT — the pantry is deducted once.
    const completionInput = {
      id: item.id,
      version: item.version,
      isCompleted: markingComplete,
      completedAt,
      ...(markingComplete && deductFromPantry != null && { deductFromPantry }),
      ...(markingComplete &&
        options?.servings != null && { servings: options.servings }),
      ...(markingComplete &&
        options?.notes != null && { notes: options.notes }),
    };

    const settled = await updateItem.send(
      { input: completionInput },
      {
        entity: { __typename: 'MealPlanItem', id: item.id },
        fields: {
          isCompleted: markingComplete,
          completedAt,
          servings: options?.servings,
          notes: options?.notes,
        },
      },
    );

    if (settled.failure) return false;

    if (markingComplete) {
      toastService.success(
        t(
          completionToast(
            hasRecipe && !!deductFromPantry,
            settled.status === 'queued',
          ),
        ),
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
