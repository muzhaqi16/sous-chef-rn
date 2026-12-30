import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { heldRow } from '#replica/useRow';
import { toastService } from '#services/toastService';
import { useUserId } from '#store/useAppStore';
import type { RecipeSummary } from './domain/recipe';
import { updateRecipeDismissalWrite } from './recipeDismissalWrites';
import {
  DISMISSED_RECIPE_TABLE,
  type DismissedRecipeFields,
} from './savedRecipeRows.generated';

/**
 * Keeps recipes out of the person's suggestions and plans, or lets them back
 * in, and says which. A dismissal is a row they leave out at once; a refusal
 * drops it.
 */
export function useRecipeDismissal() {
  const { t } = useTranslation('common');
  const viewerId = useUserId();
  const dismissing = useLocalWrite(updateRecipeDismissalWrite, {
    fallback: t('suggestions.dismissFailed'),
    present: 'toast',
  });
  const allowing = useLocalWrite(updateRecipeDismissalWrite, {
    fallback: t('suggestions.allowFailed'),
    present: 'toast',
  });

  // The server's id for a dismissal, so the row it answers is this one.
  const dismissalOf = (recipeId: string): DismissedRecipeFields => ({
    id: `user:${viewerId ?? ''}:${recipeId}`,
    recipeId,
    createdAt: new Date().toISOString(),
  });

  /** Offers Undo; does nothing with no one signed in, or when it is dismissed already. */
  const dismiss = ({ id, name }: Pick<RecipeSummary, 'id' | 'name'>) => {
    const dismissal = dismissalOf(id);
    if (!viewerId || heldRow(DISMISSED_RECIPE_TABLE, dismissal.id)) return;
    // Each send is a write of its own, whose id keys its replays: a re-send
    // under a spent key writes nothing, so it never undoes a later Undo.
    const dismissed = dismissing.send(
      { input: { recipeId: id, isDismissed: true } },
      { dismissal },
    );
    const undo = () => {
      void allowing.send(
        { input: { recipeId: id, isDismissed: false } },
        { dismissal },
        {
          settle: { fallback: t('suggestions.undoFailed') },
          // A dismissal that failed left nothing to undo; one on its way
          // keeps this behind it, as both share an `orderedBy`.
          ready: async write =>
            (await dismissed).status === 'failed' ? null : write,
        },
      );
    };
    toastService.success(t('suggestions.dismissed', { name }), {
      action: { label: t('labels.undo'), onPress: undo },
    });
  };

  /** Takes back a dismissal made earlier, on this device or another. */
  const allow = ({ id, name }: Pick<RecipeSummary, 'id' | 'name'>) => {
    if (!viewerId) return;
    void allowing.send(
      { input: { recipeId: id, isDismissed: false } },
      { dismissal: dismissalOf(id) },
    );
    toastService.success(t('suggestions.allowed', { name }));
  };

  return { dismiss, allow };
}
