/**
 * Authors and edits meal templates, local-first: create and every item mutation
 * mint an id the server accepts, so a queued replay converges on the same row.
 */

import { useApolloClient } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { generateEntityId } from '#utils/generateEntityId';
import { readRecipeRef } from '#features/mealPlan/cache/mealTemplateItem';
import { useCreateMealTemplate } from '#features/mealPlan/hooks/useCreateMealTemplate';
import type {
  CreateTemplateItemInputs,
  RemoveTemplateItemInputs,
} from '#features/mealPlan/offline/localWrites';
import type {
  CreateMealTemplateInput,
  UpdateMealTemplateInput,
  CreateMealTemplateItemInput,
  UpdateMealTemplateItemInput,
} from '#graphql/generated/schemaTypes';
import {
  createMealTemplateItemWrite,
  deleteMealTemplateItemWrite,
  updateMealTemplateWrite,
  updateMealTemplateItemWrite,
} from '#features/mealPlan/offline/localWrites';

export function useMealTemplateEditor() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const { createTemplate: create, creating } = useCreateMealTemplate();

  const updateMealTemplate = useLocalWrite(updateMealTemplateWrite, {
    fallback: t('mealTemplateBuilder.failedToSave'),
  });
  const addTemplateItem = useLocalWrite(createMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToAddItem'),
  });
  const updateTemplateItem = useLocalWrite(updateMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToSaveItem'),
  });
  const removeTemplateItem = useLocalWrite(deleteMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToRemoveItem'),
    removal: true,
  });

  // Returns the created template's id (for navigation) or null on failure.
  const createTemplate = (input: Omit<CreateMealTemplateInput, 'id'>) =>
    create(input);

  const updateTemplate = async (
    id: string,
    input: Omit<UpdateMealTemplateInput, 'id'>,
  ): Promise<boolean> => {
    const settled = await updateMealTemplate.send(
      { input: { ...input, id } },
      {
        entity: { __typename: 'MealTemplate', id },
        fields: {
          name: input.name ?? undefined,
          description: input.description,
          category: input.category,
          defaultServings: input.defaultServings,
          tags: input.tags,
          updatedAt: new Date().toISOString(),
        },
      },
    );
    return settled.status !== 'failed';
  };

  // `CreateMealTemplateItemInput.id` takes a minted id, so a replayed add
  // answers the same row and a replayed remove converges.
  const addItem = async (
    input: CreateMealTemplateItemInput,
  ): Promise<boolean> => {
    const item = { ...input, id: generateEntityId() };
    const inputs: CreateTemplateItemInputs = { item };
    const settled = await addTemplateItem.send({ input: item }, inputs);
    return settled.status !== 'failed';
  };

  const updateItem = async (
    input: UpdateMealTemplateItemInput,
  ): Promise<boolean> => {
    const { id, meal, ...flatFields } = input;
    // `meal` is an @oneOf ref naming one of `customMealName` / `recipe`, but
    // the entity carries both, so BOTH are written: the other would keep the
    // value it replaces, and offline no response reconciles it.
    const fields = {
      ...flatFields,
      ...(meal
        ? {
            customMealName: meal.customMealName ?? null,
            recipe: readRecipeRef(client.cache, meal.recipeId),
          }
        : {}),
    };

    const settled = await updateTemplateItem.send(
      { input },
      { entity: { __typename: 'MealTemplateItem', id }, fields: fields },
    );
    return settled.status !== 'failed';
  };

  /** `templateId` is the parent, whose `items` list shows the row. */
  const removeItem = async (
    itemId: string,
    templateId: string,
  ): Promise<boolean> => {
    const inputs: RemoveTemplateItemInputs = { templateId };
    const settled = await removeTemplateItem.send(
      { input: { id: itemId } },
      inputs,
    );
    return settled.status !== 'failed';
  };

  /** Empty when the cache has not seen the recipe; the save response fills it. */
  const readRecipeName = (recipeId: string): string =>
    readRecipeRef(client.cache, recipeId)?.name ?? '';

  return {
    createTemplate,
    updateTemplate,
    addItem,
    updateItem,
    removeItem,
    readRecipeName,
    creating,
    updating: updateMealTemplate.sending,
  };
}
