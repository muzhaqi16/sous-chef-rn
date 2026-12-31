import type { Recipe } from '#entities/recipe/domain/recipe';

/**
 * The author a viewer can report: someone else, and named. A catalog recipe
 * and a deleted account's review name no one.
 */
export const reportableAuthorId = (
  author: { readonly id: string } | null | undefined,
  viewerId: string | undefined,
): string | null =>
  author && viewerId && author.id !== viewerId ? author.id : null;

/** What a person may do with a recipe they opened. */
export interface RecipeRights {
  /** Theirs to edit, publish and withdraw. */
  readonly isOwner: boolean;
  readonly canFork: boolean;
  readonly canSave: boolean;
  /** Whom a report of it names; null where there is no one to report. */
  readonly reportedAuthorId: string | null;
}

export function recipeRights({
  recipe,
  viewerId,
  isSaved,
  isComplete,
}: {
  recipe: Pick<Recipe, 'createdBy' | 'status'> | undefined;
  viewerId: string | undefined;
  isSaved: boolean;
  /** The device has all of it: a fork of a stub copies only its name and image. */
  isComplete: boolean;
}): RecipeRights {
  const isOwner = !!viewerId && recipe?.createdBy?.id === viewerId;
  const reportedAuthorId = reportableAuthorId(recipe?.createdBy, viewerId);
  return {
    isOwner,
    canFork: !!recipe && !isOwner && isComplete,
    // A home's meal plan shows its members each other's unpublished recipes;
    // the API refuses to save one, and a save made before stays manageable.
    canSave: isSaved || !reportedAuthorId || recipe?.status === 'PUBLISHED',
    reportedAuthorId,
  };
}
