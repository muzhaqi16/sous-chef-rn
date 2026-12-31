import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import type { NamedMeal } from '#features/mealPlan/domain/leftOutMeal';
import { mealName } from '#features/mealPlan/utils/plannedMealText';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Says a meal is off its plan or template, by name, and what its Undo could not do. */
export function useMealRemoved() {
  const { t } = useTranslation('mealPlan');
  const readSummary = useRecipeSummaryReader();
  const nameOf = (meal: NamedMeal) =>
    mealName(meal, id => readSummary(id).recipe?.name, t);

  const sayRemoved = (
    meal: NamedMeal,
    /** Puts the meal back; none where it can't be. */
    undo: (() => void) | undefined,
  ) =>
    toastService.success(
      t('mealPlanItem.removed', { name: nameOf(meal) }),
      undo && { action: { label: t('labels.undo'), onPress: undo } },
    );

  /** A template keeps one meal per day and meal type, and another took this one's. */
  const saySlotTaken = (meal: NamedMeal) =>
    toastService.info(
      t('mealTemplateBuilder.notPutBack', { name: nameOf(meal) }),
    );

  return { sayRemoved, saySlotTaken };
}
