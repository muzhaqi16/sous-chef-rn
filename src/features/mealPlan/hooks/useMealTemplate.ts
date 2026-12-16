import type { TemplateMeal } from '#entities/mealPlan/domain/mealTemplate';
import {
  useHeldMealTemplate,
  useTemplateMeals,
} from '#entities/mealPlan/mealTemplateData';
import { useIsApiUnavailable } from '#store/useAppStore';
import { usePlannedRecipes } from '#features/mealPlan/hooks/usePlannedRecipe';
import { heldReadLoading, useFeedStalled } from '#hooks/data/feedState';

/** A template meal and the name its recipe card gives it, once one is held. */
export interface TemplateMealView extends TemplateMeal {
  readonly recipeName: string | null;
}

interface GroupedDay {
  dayOffset: number;
  items: TemplateMealView[];
}

/** A template's meals from the device, by day. */
export function useMealTemplate(templateId: string) {
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { template, notFound, refetch } = useHeldMealTemplate(templateId);
  const meals = useTemplateMeals(templateId);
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
    loading: heldReadLoading({ held: !!template, notFound, offline, stalled }),
    hasResult: !!template,
    refetch,
  };
}
