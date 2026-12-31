import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import type { NamedMeal } from '#features/mealPlan/domain/leftOutMeal';
import { mealName } from '#features/mealPlan/utils/plannedMealText';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Says a meal is off its plan or template, by name, with what puts it back. */
export function useMealRemoved() {
  const { t } = useTranslation('mealPlan');
  const readSummary = useRecipeSummaryReader();

  const sayRemoved = (
    meal: NamedMeal,
    /** Puts the meal back; none where it can't be. */
    undo: (() => void) | undefined,
  ) =>
    toastService.success(
      t('mealPlanItem.removed', {
        name: mealName(meal, id => readSummary(id).recipe?.name, t),
      }),
      undo && { action: { label: t('labels.undo'), onPress: undo } },
    );

  return { sayRemoved };
}
