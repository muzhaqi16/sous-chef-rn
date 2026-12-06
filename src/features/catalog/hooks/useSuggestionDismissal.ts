import { useTranslation } from '#i18n';
import type { SuggestionSurface } from '#graphql/generated/schemaTypes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { Settled } from '#apollo/utils/settleMutation';
import { useUserId } from '#store/useAppStore';
import { toastService } from '#services/toastService';
import { generateEntityId } from '#utils/generateEntityId';
import type { DismissedSuggestionFields } from '#entities/dismissedSuggestion/dismissalRows.generated';
import { heldDismissal } from '#entities/dismissedSuggestion/heldDismissals';
import { updateSuggestionDismissalWrite } from '#features/catalog/offline/localWrites';

interface DismissTarget {
  itemId: string;
  name: string;
}

/**
 * Dismiss/undismiss catalog items from a suggestion surface. A dismissal is a
 * held row the suggestions leave out; an Undo takes the row away, and a
 * failure drops it.
 */
export function useSuggestionDismissal(surface: SuggestionSurface) {
  const { t } = useTranslation();
  const viewerId = useUserId();
  const dismiss = useLocalWrite(updateSuggestionDismissalWrite, {
    fallback: t('addItemSheet.dismissFailed'),
    present: 'toast',
  });
  const undismiss = useLocalWrite(updateSuggestionDismissalWrite, {
    fallback: t('addItemSheet.undoFailed'),
    present: 'toast',
  });

  const undo = async (
    dismissal: DismissedSuggestionFields,
    dismissed: Promise<Settled<unknown>>,
  ) => {
    await undismiss.send(
      {
        input: {
          itemId: dismissal.itemId,
          surface,
          dismissed: false,
          idempotencyKey: generateEntityId(),
        },
      },
      { dismissal },
      {
        // A dismissal that failed left nothing to undo. One on its way or
        // queued keeps this behind it, as both share an `orderedBy`.
        ready: async write =>
          (await dismissed).status === 'failed' ? null : write,
      },
    );
  };

  const dismissSuggestion = ({ itemId, name }: DismissTarget) => {
    if (!viewerId) return;
    // The server's id for this dismissal, so the row it answers is this one.
    const dismissal: DismissedSuggestionFields = {
      id: `user:${viewerId}:${itemId}:${surface}`,
      itemId,
      surface,
      createdAt: new Date().toISOString(),
    };
    // Already held: this tap's dismissal is on its way.
    if (heldDismissal(dismissal.id)) return;
    // One key per tap, kept by the queued write and its replays: a re-send
    // under a spent key writes nothing, so it never undoes a later Undo.
    const dismissed = dismiss.send(
      {
        input: {
          itemId,
          surface,
          dismissed: true,
          idempotencyKey: generateEntityId(),
        },
      },
      { dismissal },
    );
    toastService.success(t('addItemSheet.dismissed', { name }), {
      action: {
        label: t('labels.undo'),
        onPress: () => {
          void undo(dismissal, dismissed);
        },
      },
    });
  };

  return { dismissSuggestion };
}
