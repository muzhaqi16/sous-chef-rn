/**
 * The template builder's writes, local-first, and the names its meals' recipes
 * go by.
 */
import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import { useCreateMealTemplate } from '#features/mealPlan/offline/mealPlanCreates';
import {
  useTemplateMealWrites,
  useUpdateMealTemplate,
} from '#features/mealPlan/offline/mealTemplateWrites';

export function useMealTemplateEditor() {
  const readSummary = useRecipeSummaryReader();
  const { createTemplate, creating } = useCreateMealTemplate();
  const { updateTemplate, updating } = useUpdateMealTemplate();
  const { addMeal, updateMeal, removeMeal } = useTemplateMealWrites();

  /** The held row's name, else the copy a pick left; empty with neither. */
  const readRecipeName = (recipeId: string): string =>
    readSummary(recipeId).recipe?.name ?? '';

  return {
    createTemplate,
    updateTemplate,
    addMeal,
    updateMeal,
    removeMeal,
    readRecipeName,
    creating,
    updating,
  };
}
