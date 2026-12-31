import { useState } from 'react';
import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import {
  isSlotTaken,
  type TemplateSlot,
} from '#features/mealPlan/domain/templateSlot';
import { useMealTemplateForEdit } from '#features/mealPlan/hooks/useMealTemplateForEdit';
import { useCreateMealTemplate } from '#features/mealPlan/offline/mealPlanCreates';
import {
  useTemplateMealWrites,
  useUpdateMealTemplate,
} from '#features/mealPlan/offline/mealTemplateWrites';
import { DEFAULT_PLAN_SERVINGS } from '#features/mealPlan/utils/createMealPlanFormConfig';
import {
  builderMealOf,
  newMealOf,
  newMealTemplate,
  templateChanges,
  templateMealChanges,
  templateMealOf,
  type BuilderMeal,
  type TemplateFormDirty,
  type TemplateFormValues,
  type TemplateItemFormDirty,
  type TemplateItemFormValues,
} from '#features/mealPlan/utils/mealTemplateBuilderFormConfig';
import { generateId } from '#utils/generateId';

/** What became of a meal; `slotTaken` when another holds its day and meal type. */
export type TemplateMealOutcome = 'saved' | 'slotTaken' | 'failed';

/**
 * The template a person builds, and the saves of it. A saved template's meals
 * are written one by one; a new one's are held here until it is made with them.
 */
export function useMealTemplateEditor(templateId: string | undefined) {
  const readSummary = useRecipeSummaryReader();
  const { createTemplate, creating } = useCreateMealTemplate();
  const { updateTemplate, updating } = useUpdateMealTemplate();
  const { addMeal, updateMeal, removeMeal } = useTemplateMealWrites();
  const { template, items, recipeNameOf, state, refetch } =
    useMealTemplateForEdit(templateId);
  const [drafts, setDrafts] = useState<BuilderMeal[]>([]);

  const meals: BuilderMeal[] = templateId
    ? items.map(item => ({
        key: item.id,
        dayOffset: item.dayOffset,
        mealType: item.mealType,
        customMealName: item.customMealName ?? '',
        recipeId: item.recipe?.id ?? null,
        recipeName: item.recipe ? recipeNameOf(item.recipe.id) : '',
        servings: item.servings ?? template?.servings ?? DEFAULT_PLAN_SERVINGS,
      }))
    : drafts;

  /** Adds the meal the form states, or saves it over the one at `editingKey`. */
  const saveMeal = async (
    values: TemplateItemFormValues,
    dirty: TemplateItemFormDirty,
    editingKey: string | null,
  ): Promise<TemplateMealOutcome> => {
    const slot: TemplateSlot = templateMealOf(values);
    const others = meals.filter(meal => meal.key !== editingKey);
    if (isSlotTaken(others, slot)) return 'slotTaken';

    if (!templateId) {
      // An id of its own: an index would repeat once a meal is removed.
      const draft = builderMealOf(
        values,
        editingKey ?? `draft-${generateId()}`,
      );
      setDrafts(held =>
        editingKey === null
          ? [...held, draft]
          : held.map(meal => (meal.key === editingKey ? draft : meal)),
      );
      return 'saved';
    }

    const landed =
      editingKey === null
        ? await addMeal(templateId, templateMealOf(values))
        : await updateMeal(
            editingKey,
            templateMealChanges(
              values,
              dirty,
              meals.find(meal => meal.key === editingKey),
            ),
          );
    return landed ? 'saved' : 'failed';
  };

  const removeMealAt = (key: string) => {
    if (templateId) void removeMeal(key);
    else setDrafts(held => held.filter(meal => meal.key !== key));
  };

  /**
   * Resolves whether the template stands. Refused for a save made elsewhere,
   * it calls `onLatestShown` to show the template as held.
   */
  const saveTemplate = async (
    values: TemplateFormValues,
    dirty: TemplateFormDirty,
    onLatestShown: () => void,
  ): Promise<boolean> => {
    if (templateId) {
      return updateTemplate(
        templateId,
        templateChanges(values, dirty),
        onLatestShown,
      );
    }
    const madeId = await createTemplate(
      newMealTemplate(values, drafts.map(newMealOf)),
    );
    return madeId !== null;
  };

  /** The held row's name, else the copy a pick left; empty with neither. */
  const readRecipeName = (recipeId: string): string =>
    readSummary(recipeId).recipe?.name ?? '';

  return {
    template,
    meals,
    holdsDrafts: drafts.length > 0,
    state,
    refetch,
    saveMeal,
    removeMeal: removeMealAt,
    saveTemplate,
    readRecipeName,
    saving: creating || updating,
  };
}
