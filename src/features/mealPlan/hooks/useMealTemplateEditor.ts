/**
 * Authors and edits meal templates, local-first: create and every item mutation
 * mint an id the server accepts, so a queued replay converges on the same row.
 */

import { useState } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { readVersion } from '#apollo/utils/entityWriteChain';
import { alertService } from '#services/alertService';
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
import { GetMealTemplateForEditDocument } from '#features/mealPlan/graphql/mealTemplate.generated';

export function useMealTemplateEditor() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const { createTemplate: create, creating } = useCreateMealTemplate();

  // A stale version means another member changed the row since: show theirs.
  const showLatest = () =>
    client.refetchQueries({ include: [GetMealTemplateForEditDocument] });
  // Counts the details re-read after a conflict, so the form refills from it.
  const [latestRead, setLatestRead] = useState(0);

  const updateMealTemplate = useLocalWrite(updateMealTemplateWrite, {
    fallback: t('mealTemplateBuilder.failedToSave'),
    onVersionConflict: () => {
      void showLatest().then(() => {
        setLatestRead(read => read + 1);
      });
    },
  });
  const addTemplateItem = useLocalWrite(createMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToAddItem'),
  });
  const updateTemplateItem = useLocalWrite(updateMealTemplateItemWrite, {
    fallback: t('mealTemplateBuilder.failedToSaveItem'),
    onVersionConflict: () => {
      void showLatest();
    },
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
    input: Omit<UpdateMealTemplateInput, 'id' | 'version'>,
  ): Promise<boolean> => {
    const entity = { __typename: 'MealTemplate', id };
    const version = readVersion(client.cache, entity);
    if (version === undefined) {
      alertService.alert(
        t('labels.error'),
        t('mealTemplateBuilder.failedToSave'),
      );
      return false;
    }

    const settled = await updateMealTemplate.send(
      { input: { ...input, id, version } },
      {
        entity,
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
    input: Omit<UpdateMealTemplateItemInput, 'version'>,
  ): Promise<boolean> => {
    const { id, meal, ...flatFields } = input;
    const entity = { __typename: 'MealTemplateItem', id };
    const version = readVersion(client.cache, entity);
    if (version === undefined) {
      alertService.alert(
        t('labels.error'),
        t('mealTemplateBuilder.failedToSaveItem'),
      );
      return false;
    }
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
      { input: { ...input, version } },
      { entity, fields: fields },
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
    latestRead,
    creating,
    updating: updateMealTemplate.sending,
  };
}
