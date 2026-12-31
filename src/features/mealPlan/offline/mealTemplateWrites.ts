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
import { heldTemplateNow } from '#entities/mealPlan/mealTemplateData';
import {
  isSlotTaken,
  type TemplateMealOutcome,
  type TemplateSlot,
} from '#features/mealPlan/domain/templateSlot';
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

/** Whether another meal holds the slot as the write is made: the server refuses a second. */
const isSlotHeld = (templateId: string, slot: TemplateSlot, id?: string) =>
  isSlotTaken(
    (heldTemplateNow(templateId)?.meals ?? []).filter(meal => meal.id !== id),
    slot,
  );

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

  /** `saved` once the meal stands or waits to be sent. */
  const addMeal = async (
    templateId: string,
    meal: NewTemplateMeal,
  ): Promise<TemplateMealOutcome> => {
    if (isSlotHeld(templateId, meal)) return 'slotTaken';
    const item = { ...meal, templateId, id: meal.id ?? generateEntityId() };
    const inputs: CreateTemplateItemInputs = { item };
    const settled = await add.send({ input: item }, inputs);
    return settled.status === 'failed' ? 'failed' : 'saved';
  };

  const updateMeal = async (
    id: string,
    { meal, ...same }: TemplateMealChanges,
  ): Promise<TemplateMealOutcome> => {
    const held = heldTemplateMeal(id);
    if (!held) {
      await unread('MealTemplateItem', {
        ...updateSettle,
        document: updateMealTemplateItemWrite.document,
      });
      return 'failed';
    }
    const slot = {
      dayOffset: same.dayOffset ?? held.dayOffset,
      mealType: same.mealType ?? held.mealType,
    };
    if (isSlotHeld(held.templateId, slot, id)) {
      return 'slotTaken';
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
    return settled.status === 'failed' ? 'failed' : 'saved';
  };

  /** Resolves whether the meal is off, or its removal waits to be sent. */
  const removeMeal = async (id: string): Promise<boolean> => {
    const settled = await remove.send(
      { input: { id } },
      { ofId: heldTemplateMeal(id)?.templateId },
    );
    return settled.status !== 'failed';
  };

  return { addMeal, updateMeal, removeMeal };
}
