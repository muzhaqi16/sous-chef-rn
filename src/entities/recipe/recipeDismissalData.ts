import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { heldRow } from '#replica/useRow';
import { useUserId } from '#store/useAppStore';
import { updateRecipeDismissalWrite } from './recipeDismissalWrites';
import {
  DISMISSED_RECIPE_TABLE,
  type DismissedRecipeFields,
} from './savedRecipeRows.generated';

/** What a dismissal and its Undo say when the server refuses them. */
interface DismissalCopy {
  dismissFailed: string;
  undoFailed: string;
}

/**
 * Keeps recipes out of the person's suggestions and plans ("Not for me"). A
 * dismissal is a row they leave out at once; a refusal drops it. `dismiss`
 * returns its Undo, or null where it sent nothing: no one is signed in, or
 * the recipe is dismissed already.
 */
export function useDismissRecipe({ dismissFailed, undoFailed }: DismissalCopy) {
  const viewerId = useUserId();
  const dismissing = useLocalWrite(updateRecipeDismissalWrite, {
    fallback: dismissFailed,
    present: 'toast',
  });
  const undoing = useLocalWrite(updateRecipeDismissalWrite, {
    fallback: undoFailed,
    present: 'toast',
  });

  const dismiss = (recipeId: string): (() => Promise<void>) | null => {
    if (!viewerId) return null;
    // The server's id for this dismissal, so the row it answers is this one.
    const dismissal: DismissedRecipeFields = {
      id: `user:${viewerId}:${recipeId}`,
      recipeId,
      createdAt: new Date().toISOString(),
    };
    if (heldRow(DISMISSED_RECIPE_TABLE, dismissal.id)) return null;
    // Each send is a write of its own, whose id keys its replays: a re-send
    // under a spent key writes nothing, so it never undoes a later Undo.
    const dismissed = dismissing.send(
      { input: { recipeId, isDismissed: true } },
      { dismissal },
    );
    return async () => {
      await undoing.send(
        { input: { recipeId, isDismissed: false } },
        { dismissal },
        {
          // A dismissal that failed left nothing to undo; one on its way
          // keeps this behind it, as both share an `orderedBy`.
          ready: async write =>
            (await dismissed).status === 'failed' ? null : write,
        },
      );
    };
  };

  return { dismiss };
}
