import { useEffect, useRef, useState } from 'react';
import { useRecipeSummaryReader } from '#entities/recipe/recipeData';
import {
  isSlotTaken,
  type TemplateMealOutcome,
} from '#features/mealPlan/domain/templateSlot';
import { useMealRemoved } from '#features/mealPlan/hooks/useMealRemoved';
import { useMealTemplateForEdit } from '#features/mealPlan/hooks/useMealTemplateForEdit';
import { useSayLeftOut } from '#features/mealPlan/hooks/useSayLeftOut';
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
import { restatedMeal } from '#features/mealPlan/utils/mealReference';
import { generateId } from '#utils/generateId';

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
  const { sayRemoved, saySlotTaken } = useMealRemoved();
  const sayLeftOut = useSayLeftOut();
  const [drafts, setDrafts] = useState<BuilderMeal[]>([]);
  // What a toast's Undo reads: it is tapped renders after it was offered.
  const draftsNow = useRef(drafts);
  useEffect(() => {
    draftsNow.current = drafts;
  }, [drafts]);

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
    const stated = templateMealOf(values);
    if (!templateId) {
      const others = drafts.filter(meal => meal.key !== editingKey);
      if (isSlotTaken(others, stated)) return 'slotTaken';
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

    return editingKey === null
      ? addMeal(templateId, stated)
      : updateMeal(
          editingKey,
          templateMealChanges(
            values,
            dirty,
            meals.find(meal => meal.key === editingKey),
          ),
        );
  };

  const removeSavedMeal = async (ofTemplate: string, key: string) => {
    const item = items.find(({ id }) => id === key);
    if (!(await removeMeal(key)) || !item) return;
    const { dayOffset } = item;
    const restated = restatedMeal(item);
    const putBack = async (meal: NonNullable<typeof restated>) => {
      const outcome = await addMeal(ofTemplate, { dayOffset, ...meal });
      if (outcome === 'slotTaken') saySlotTaken(item);
    };
    sayRemoved(
      item,
      restated
        ? () => {
            void putBack(restated);
          }
        : undefined,
    );
  };

  const removeDraft = (key: string) => {
    const draft = drafts.find(meal => meal.key === key);
    if (!draft) return;
    setDrafts(held => held.filter(meal => meal !== draft));
    const { mealType, customMealName, recipeId } = draft;
    const named = {
      mealType,
      customMealName,
      recipe: recipeId ? { id: recipeId } : null,
    };
    sayRemoved(named, () => {
      if (isSlotTaken(draftsNow.current, draft)) saySlotTaken(named);
      else setDrafts(held => [...held, draft]);
    });
  };

  const removeMealAt = (key: string) => {
    if (templateId) void removeSavedMeal(templateId, key);
    else removeDraft(key);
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
    const made = await createTemplate(
      newMealTemplate(values, drafts.map(newMealOf)),
    );
    if (made) sayLeftOut(made.leftOut);
    return made !== null;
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
