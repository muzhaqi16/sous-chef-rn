import type { MealTemplateItemRow } from '#entities/mealPlan/mealTemplateRows.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useRowMealTemplate } from '#features/mealPlan/offline/useRowMealPlans';
import { usePlannedRecipes } from '#features/mealPlan/hooks/usePlannedRecipe';

/** A template meal and the name its recipe card gives it, once one is held. */
export type TemplateMealView = MealTemplateItemRow & {
  recipeName: string | null;
};

interface GroupedDay {
  dayOffset: number;
  items: TemplateMealView[];
}

/** A template's meals from the device, by day. */
export function useMealTemplate(templateId: string) {
  const offline = useIsApiUnavailable();
  const { template, meals, notFound, refetch } = useRowMealTemplate(templateId);
  const cards = usePlannedRecipes(
    meals.flatMap(meal => (meal.recipe ? [meal.recipe.id] : [])),
  );
  const nameOf = (recipeId: string) =>
    cards.find(card => card?.id === recipeId)?.name ?? null;

  const days = new Map<number, TemplateMealView[]>();
  for (const meal of meals) {
    const view = {
      ...meal,
      recipeName: meal.recipe ? nameOf(meal.recipe.id) : null,
    };
    days.set(meal.dayOffset, [...(days.get(meal.dayOffset) ?? []), view]);
  }
  const groupedByDay: GroupedDay[] = [...days.entries()]
    .sort(([a], [b]) => a - b)
    .map(([dayOffset, items]) => ({ dayOffset, items }));

  return {
    groupedByDay,
    loading: !template && !notFound && !offline,
    hasResult: !!template,
    refetch,
  };
}
