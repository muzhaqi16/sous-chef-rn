import { eq } from 'drizzle-orm';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import {
  PANTRY_ITEM_TABLE,
  pantryItemRows,
} from '#entities/pantryItem/pantryRows.generated';
import {
  SHOPPING_LIST_ITEM_TABLE,
  shoppingListItemRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import type { RowStore } from '#replica/rowStore';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow } from '#replica/useRow';
import { useUserId } from '#store/useAppStore';
import { generateEntityId } from '#utils/generateEntityId';
import type { SuggestionSurface } from './domain/dismissal';
import {
  DISMISSED_SUGGESTION_TABLE,
  dismissedSuggestionRows,
  type DismissedSuggestionFields,
} from './dismissalRows.generated';
import { updateSuggestionDismissalWrite } from './dismissalWrites';

const NONE: ReadonlySet<string> = new Set();

/** The items the target list or pantry holds. */
function heldIn(
  store: RowStore,
  surface: SuggestionSurface,
  targetId: string,
): string[] {
  const db = rowDb(store);
  return surface === 'PANTRY'
    ? db
        .select({ itemId: pantryItemRows.itemId })
        .from(pantryItemRows)
        .where(eq(pantryItemRows.pantryId, targetId))
        .all()
        .map(({ itemId }) => itemId)
    : db
        .select({ item: shoppingListItemRows.item })
        .from(shoppingListItemRows)
        .where(eq(shoppingListItemRows.listId, targetId))
        .all()
        .flatMap(({ item }) => (item ? [item.id] : []));
}

const tablesOf = (surface: SuggestionSurface) => [
  DISMISSED_SUGGESTION_TABLE.name,
  surface === 'PANTRY' ? PANTRY_ITEM_TABLE.name : SHOPPING_LIST_ITEM_TABLE.name,
];

/**
 * The items a sheet's catalog sections leave out, as the server leaves them
 * out: what the target holds, and what the person dismissed on its surface,
 * on this device or another.
 */
export function useNotSuggested(
  surface: SuggestionSurface,
  targetId: string | undefined,
): ReadonlySet<string> {
  return useTableRead(
    targetId ? heldReplica() : null,
    tablesOf(surface),
    `notSuggested:${surface}:${targetId ?? ''}`,
    store =>
      targetId
        ? new Set([
            ...heldIn(store, surface, targetId),
            ...rowDb(store)
              .select({ itemId: dismissedSuggestionRows.itemId })
              .from(dismissedSuggestionRows)
              .where(eq(dismissedSuggestionRows.surface, surface))
              .all()
              .map(({ itemId }) => itemId),
          ])
        : NONE,
    NONE,
  );
}

/** What a dismissal and its Undo say when the server refuses them. */
interface DismissalCopy {
  dismissFailed: string;
  undoFailed: string;
}

/**
 * Dismisses catalog items from `surface`'s suggestions. A dismissal is a row
 * the suggestions leave out at once; a refusal drops it. `dismiss` returns
 * its Undo, or null where it sent nothing: no one is signed in, or the item's
 * dismissal is already on its way.
 */
export function useDismissSuggestion(
  surface: SuggestionSurface,
  { dismissFailed, undoFailed }: DismissalCopy,
) {
  const viewerId = useUserId();
  const dismissing = useLocalWrite(updateSuggestionDismissalWrite, {
    fallback: dismissFailed,
    present: 'toast',
  });
  const undoing = useLocalWrite(updateSuggestionDismissalWrite, {
    fallback: undoFailed,
    present: 'toast',
  });

  const dismiss = (itemId: string): (() => Promise<void>) | null => {
    if (!viewerId) return null;
    // The server's id for this dismissal, so the row it answers is this one.
    const dismissal: DismissedSuggestionFields = {
      id: `user:${viewerId}:${itemId}:${surface}`,
      itemId,
      surface,
      createdAt: new Date().toISOString(),
    };
    if (heldRow(DISMISSED_SUGGESTION_TABLE, dismissal.id)) return null;
    // One key per send, kept by the queued write and its replays: a re-send
    // under a spent key writes nothing, so it never undoes a later Undo.
    const dismissed = dismissing.send(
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
    return async () => {
      await undoing.send(
        {
          input: {
            itemId,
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
  };

  return { dismiss };
}
