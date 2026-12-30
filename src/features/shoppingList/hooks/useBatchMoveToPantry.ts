import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { emitTutorialEvent } from '#domain/tutorialEvents';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { askForReviewAfterSuccess } from '#services/telemetry/reviewPrompt';
import { movePurchasedItemsToPantryWrite } from '#features/shoppingList/offline/localWrites';
import { movesOnPhone } from '#features/shoppingList/offline/movedLines';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { awaitsServer } from '#apollo/utils/settleMutation';
import { useTranslation } from '#i18n';
import { generateEntityId } from '#utils/generateEntityId';
import { todayKey } from '#utils/dateUtils';
import { cappedNames } from '#utils/cappedNames';
import { chunked } from '#utils/chunked';

/** The API's cap on the lines one move sends: more go in several. */
const LINES_PER_MOVE = 50;

interface UseBatchMoveToPantryOptions {
  currentListId: string | undefined;
  /**
   * The lines still to put away, passed in rather than re-read: the move sends
   * exactly the lines the confirmation counts.
   */
  purchasedItems: readonly { id: string }[];
  /** Whether the person may take lines off the list; else the moved ones stay. */
  canRemoveItems: boolean;
  onSuccess?: () => void;
}

interface UseBatchMoveToPantryReturn {
  batchMoveToPantry: () => Promise<void>;
  loading: boolean;
}

export function useBatchMoveToPantry({
  currentListId,
  purchasedItems,
  canRemoveItems,
  onSuccess,
}: UseBatchMoveToPantryOptions): UseBatchMoveToPantryReturn {
  const { t } = useTranslation('shoppingList');
  const move = useLocalWrite(movePurchasedItemsToPantryWrite, {
    fallback: t('errors.codes.genericRetry'),
  });

  const batchMoveToPantry = async () => {
    if (!currentListId) {
      toastService.error(t('moveToPantry.noListSelected'));
      return;
    }
    // Every bucket empty is the ordinary steady state — a second press with
    // nothing newly purchased — so it must not read like a failure.
    if (purchasedItems.length === 0) {
      toastService.info(t('moveToPantry.nothingLeftToMove'));
      return;
    }

    // One client-minted id per line: the stack it opens, or the batch it adds
    // where the pantry already stocks the item. `today` is the day of the
    // move, kept by a queued replay.
    const lines = purchasedItems.map(item => ({
      shoppingListItemId: item.id,
      pantryItemId: generateEntityId(),
    }));
    const today = todayKey();
    const now = new Date().toISOString();

    let queuedCount = 0;
    let refused = false;
    let movedCount = 0;
    let alreadyThereCount = 0;
    let failedCount = 0;
    const failed: {
      name: string | undefined;
      code?: string;
      errorId?: string | null;
    }[] = [];
    for (const chunk of chunked(lines, LINES_PER_MOVE)) {
      const { nameOf, outcome } = movesOnPhone(
        chunk.map(line => line.shoppingListItemId),
      );
      const settled = await move.send(
        {
          input: {
            shoppingListId: currentListId,
            lines: chunk,
            today,
            shouldRemoveFromList: canRemoveItems,
          },
        },
        { now },
      );
      if (settled.status === 'failed') {
        refused = true;
        break;
      }
      if (awaitsServer(settled)) {
        queuedCount += chunk.length;
        continue;
      }
      // With no server to say what it did, the phone's own rows do.
      if (settled.status === 'queued') {
        const { moved, alreadyThere, left } = outcome();
        movedCount += moved;
        alreadyThereCount += alreadyThere;
        failedCount += left.length;
        failed.push(...left.map(id => ({ name: nameOf(id) })));
        continue;
      }
      const payload = appliedPayload(settled.data);
      if (!payload) continue;
      // succeeded = lines THIS call moved; skipped = lines already stocked;
      // failed = the unsuccessful results.
      movedCount += payload.summary.succeeded;
      alreadyThereCount += payload.summary.skipped;
      failedCount += payload.summary.failed;
      for (const line of payload.results) {
        if (line.didSucceed) continue;
        failed.push({
          name: nameOf(line.shoppingListItemId),
          code: line.failure?.code,
          errorId: line.failure?.errorId,
        });
      }
    }

    const answered = movedCount + alreadyThereCount + failedCount;
    if (refused && queuedCount + answered === 0) return;

    Telemetry.trackEvent('batch_move_purchased_to_pantry', {
      shopping_list_id: currentListId,
      state: queuedCount > 0 ? 'queued' : 'recorded',
      // A queued line shows in the pantry already, so it counts as moved.
      moved_count: movedCount + queuedCount,
      already_in_pantry_count: alreadyThereCount,
      failed_count: failedCount,
      // A count alone cannot tell a validation refusal from a database fault.
      // Distinct codes keep this bounded; the capped ids are how support finds
      // the server-side log for a failure nobody can reproduce.
      failed_codes: [...new Set(failed.flatMap(line => line.code ?? []))]
        .sort()
        .join(','),
      failed_error_ids: failed
        .map(line => line.errorId)
        .filter((id): id is string => !!id)
        .slice(0, 3)
        .join(','),
    });

    // A queued move has no summary yet, so it reports as pending.
    if (queuedCount > 0) {
      emitTutorialEvent('list.movedToPantry');
      toastService.success(t('moveToPantry.queued'));
      onSuccess?.();
      askForReviewAfterSuccess();
      return;
    }
    if (movedCount > 0) emitTutorialEvent('list.movedToPantry');

    if (movedCount > 0) {
      const alreadyThere =
        alreadyThereCount > 0
          ? t('moveToPantry.alreadyThereSuffix', {
              count: alreadyThereCount,
            })
          : '';
      toastService.success(
        t('moveToPantry.movedItems', {
          count: movedCount,
          skipped: alreadyThere,
        }),
      );
      askForReviewAfterSuccess();
    } else if (alreadyThereCount > 0) {
      // Nothing moved because the pantry already held these lines. That is a
      // success for the user, not the "nothing could be moved" message.
      toastService.info(
        t('moveToPantry.allAlreadyThere', {
          count: alreadyThereCount,
        }),
      );
    } else if (failedCount === 0) {
      toastService.info(t('moveToPantry.nothingLeftToMove'));
    } else {
      toastService.info(t('moveToPantry.noItemsMoved'));
    }

    // Reported separately so a partial success still says what did not land. A
    // line is named as the list names it: the server's name for one it refused
    // can be an English placeholder.
    if (failedCount > 0) {
      const { shown: names } = cappedNames(
        failed.map(line => line.name ?? t('labels.item')),
      );
      toastService.error(
        t('moveToPantry.failedItems', { count: failedCount, names }),
      );
    }

    onSuccess?.();
  };

  return {
    batchMoveToPantry,
    loading: move.sending,
  };
}
