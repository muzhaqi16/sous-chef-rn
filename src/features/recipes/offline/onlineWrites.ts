import { OpenCatalogRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import { CreateRecipeCaptureDocument } from '#features/recipes/hooks/useRecipeCapture.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const RECIPE_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(CreateRecipeCaptureDocument, { needs: 'serverWork' }),
  defineOnlineWrite(OpenCatalogRecipeDocument, { needs: 'serverWork' }),
];
