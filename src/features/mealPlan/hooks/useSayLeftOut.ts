import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import type { LeftOutMeal } from '#features/mealPlan/domain/leftOutMeal';
import { leftOutMealsText } from '#features/mealPlan/utils/leftOutMealsText';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** Says which meals a plan or template was made without, and why; nothing for none. */
export function useSayLeftOut() {
  const { t } = useTranslation('mealPlan');
  const readSummary = useRecipeSummaryReader();

  return (leftOut: readonly LeftOutMeal[]): void => {
    const said = leftOutMealsText(
      leftOut,
      id => readSummary(id).recipe?.name,
      t,
    );
    if (said) toastService.info(said);
  };
}
