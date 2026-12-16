import {
  useHeldMealTemplate,
  useTemplateMeals,
} from '#entities/mealPlan/mealTemplateData';
import { useIsApiUnavailable } from '#store/useAppStore';
import { useDataState } from '#hooks/app/useDataState';
import { usePlannedRecipes } from '#features/mealPlan/hooks/usePlannedRecipe';
import { heldReadLoading, useFeedStalled } from '#hooks/data/feedState';

/** The template an edit session loads from the device; none while creating a new one. */
export function useMealTemplateForEdit(templateId: string | undefined) {
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const { template, notFound, refetch } = useHeldMealTemplate(
    templateId ?? null,
  );
  const meals = useTemplateMeals(templateId ?? null);
  const cards = usePlannedRecipes(
    meals.flatMap(meal => (meal.recipe ? [meal.recipe.id] : [])),
  );
  const state = useDataState({
    loading:
      !!templateId &&
      heldReadLoading({ held: !!template, notFound, offline, stalled }),
    hasResult: !!template,
    isEmpty: !template,
    skipped: !templateId,
  });

  return {
    template,
    items: meals,
    /** The name a meal's recipe card gives it; empty until a card is held. */
    recipeNameOf: (recipeId: string) =>
      cards.find(card => card?.id === recipeId)?.name ?? '',
    state,
    refetch,
  };
}
