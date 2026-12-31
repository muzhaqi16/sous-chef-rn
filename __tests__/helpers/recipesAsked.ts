import type { OperationVariables } from '@apollo/client';
import { isRecord } from '#utils/isRecord';

/** The recipes a read of many names, in the order asked. */
export const recipesAsked = ({ recipes }: OperationVariables) =>
  (Array.isArray(recipes) ? recipes : [])
    .filter(isRecord)
    .map(({ recipeId, servingsToCook }) => ({
      recipeId: String(recipeId),
      servingsToCook,
    }));
