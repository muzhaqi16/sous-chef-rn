import { firstNonBlank } from '#domain/firstNonBlank';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import { MEAL_TYPE_LABEL_KEYS } from '#features/mealPlan/utils/mealPlanEnumLabels';
import type { MealNaming } from '#features/mealPlan/utils/mealReference';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Says a meal is off its plan or template, by name, with what puts it back. */
export function useMealRemoved() {
  const { t } = useTranslation('mealPlan');
  const readSummary = useRecipeSummaryReader();

  const nameOf = ({
    recipe,
    customMealName,
    mealType,
  }: MealNaming & { readonly mealType: MealType }): string =>
    firstNonBlank(
      recipe ? readSummary(recipe.id).recipe?.name : null,
      customMealName,
    ) ?? t(MEAL_TYPE_LABEL_KEYS[mealType]);

  const sayRemoved = (
    meal: Parameters<typeof nameOf>[0],
    /** Puts the meal back; none where it can't be. */
    undo: (() => void) | undefined,
  ) =>
    toastService.success(
      t('mealPlanItem.removed', { name: nameOf(meal) }),
      undo && { action: { label: t('labels.undo'), onPress: undo } },
    );

  return { sayRemoved };
}
