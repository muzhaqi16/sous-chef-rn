/**
 * A template's edits from the app's values. An edit states as its lock the
 * version of the row the device holds as it sends; an added meal is minted its
 * id, so a replay converges on it.
 */
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import type {
  MealTemplateChanges,
  NewTemplateMeal,
  TemplateMealChanges,
} from '#entities/mealPlan/domain/mealTemplate';
import { useTranslation } from '#i18n';
import { generateEntityId } from '#utils/generateEntityId';
import {
  createMealTemplateItemWrite,
  deleteMealTemplateItemWrite,
  recipeOf,
  updateMealTemplateItemWrite,
  updateMealTemplateWrite,
  type CreateTemplateItemInputs,
} from './localWrites';
import { unread } from './mealPlanWrites';
import { heldMealTemplate, heldTemplateMeal } from './useRowMealPlans';

/** A template's own fields. A save made elsewhere since is refused, not overwritten. */
export function useUpdateMealTemplate() {
  const { t } = useTranslation('mealPlan');
  const settle: WriteSettle = {
    fallback: t('mealTemplateBuilder.failedToSave'),
  };
  const update = useLocalWrite(updateMealTemplateWrite, settle);

  /**
   * Resolves whether the change stands or waits to be sent. Refused for a save
   * made elsewhere, it calls `onLatestShown` to show the template as held.
   */
  const updateTemplate = async (
    id: string,
    {
      templateCategory: category,
      servings,
      tags,
      ...same
    }: MealTemplateChanges,
    onLatestShown: () => void,
  ): Promise<boolean> => {
    const template = heldMealTemplate(id);
    if (!template) {
      await unread('MealTemplate', {
        ...settle,
        document: updateMealTemplateWrite.document,
      });
      return false;
    }
    const changed = {
      ...same,
      templateCategory: category,
      defaultServings: servings,
      tags: tags && [...tags],
    };
    const settled = await update.send(
      { input: { ...changed, id, version: template.version } },
      {
        entity: { __typename: 'MealTemplate', id },
        fields: { ...changed, updatedAt: new Date().toISOString() },
      },
      { settle: { onVersionConflict: onLatestShown } },
    );
    return settled.status !== 'failed';
  };

  return { updateTemplate, updating: update.sending };
}

/** A template's meals: added and removed by id, edited at the version held. */
export function useTemplateMealWrites() {
  const { t } = useTranslation('mealPlan');
  const add = useLocalWrite(createMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToAddItem'),
  });
  const updateSettle: WriteSettle = {
    fallback: t('mealTemplateBuilder.failedToSaveItem'),
  };
  const update = useLocalWrite(updateMealTemplateItemWrite, updateSettle);
  const remove = useLocalWrite(deleteMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToRemoveItem'),
    removal: true,
  });

  /** Each resolves whether the change stands or waits to be sent. */
  const addMeal = async (
    templateId: string,
    meal: NewTemplateMeal,
  ): Promise<boolean> => {
    const item = { ...meal, templateId, id: meal.id ?? generateEntityId() };
    const inputs: CreateTemplateItemInputs = { item };
    const settled = await add.send({ input: item }, inputs);
    return settled.status !== 'failed';
  };

  const updateMeal = async (
    id: string,
    { meal, ...same }: TemplateMealChanges,
  ): Promise<boolean> => {
    const held = heldTemplateMeal(id);
    if (!held) {
      await unread('MealTemplateItem', {
        ...updateSettle,
        document: updateMealTemplateItemWrite.document,
      });
      return false;
    }
    // A meal is named by its recipe or by itself, and the row holds both, so
    // both are written: the other would keep the value it replaces.
    const named = meal && {
      customMealName: 'customMealName' in meal ? meal.customMealName : null,
      recipe: recipeOf(meal),
    };
    const settled = await update.send(
      { input: { ...same, ...(meal && { meal }), id, version: held.version } },
      {
        entity: { __typename: 'MealTemplateItem', id },
        fields: { ...same, ...named },
        ofId: held.templateId,
      },
    );
    return settled.status !== 'failed';
  };

  const removeMeal = async (id: string): Promise<boolean> => {
    const settled = await remove.send(
      { input: { id } },
      { ofId: heldTemplateMeal(id)?.templateId },
    );
    return settled.status !== 'failed';
  };

  return { addMeal, updateMeal, removeMeal };
}
