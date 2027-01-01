/**
 * Local-first: the list is held under the minted id until the server answers;
 * the caller's own replay converges on it, and an id another account holds
 * answers CONFLICT, which drops it and reports it.
 * The first 50 lines it is made with ride the create and show with it.
 */

import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { createShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import {
  firstWrite,
  newLines,
  newListWrite,
  type NewListWrite,
} from '#features/shoppingList/offline/newLines';
import { useUser } from '#store/useAppStore';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { refusedNames } from '#utils/errors/refusedNames';
import { generateEntityId } from '#utils/generateEntityId';

/** The created list: the server's when it answered, the local one when queued. */
export type CreateShoppingListOutcome =
  | {
      status: 'created';
      shoppingList: { id: string; name: string };
      /** The lines it was made with that were refused, and why; the list stands without them. */
      refusedLines: string | null;
    }
  | { status: 'failed'; body: string };

export function useCreateShoppingList(fallbackErrorMessage: string) {
  const user = useUser();
  const { addLines, adding } = useAddShoppingRows();

  const create = useLocalWrite(createShoppingListWrite, {
    fallback: fallbackErrorMessage,
    present: 'none',
  });

  // Materializing the ownership row needs an auth identity; without one the
  // create is online-only (no create surface should hit this).
  const owner = user && {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
  };

  const send = async (
    name: string,
    id: string,
    write: NewListWrite,
  ): Promise<CreateShoppingListOutcome> => {
    const settled = await create.send(write.variables, write.inputs);
    if (settled.status === 'failed') {
      return {
        status: 'failed',
        body: settled.failure?.body ?? fallbackErrorMessage,
      };
    }
    const created = appliedPayload(settled.data)?.shoppingList;
    if (created) {
      return {
        status: 'created',
        shoppingList: created,
        refusedLines: settled.refusedElements
          ? refusedNames(
              settled.refusedElements,
              at => write.inputs.rows[at]?.itemName,
            )
          : null,
      };
    }
    // Queued: the local list stands and the create replays under the same id.
    if (user) {
      return {
        status: 'created',
        shoppingList: { id, name },
        refusedLines: null,
      };
    }
    return { status: 'failed', body: fallbackErrorMessage };
  };

  const createShoppingList = async (
    list: NewShoppingList,
    lines: readonly NewListLine[] = [],
    /** Given by a caller that names the list before it is answered. */
    id = generateEntityId(),
  ): Promise<CreateShoppingListOutcome> => {
    const { carried, rest } = firstWrite(lines);
    const made = await send(
      list.name,
      id,
      newListWrite(list, id, owner, newLines(carried, id)),
    );
    if (made.status === 'failed' || rest.length === 0) return made;
    const refused = await addLines(
      made.shoppingList.id,
      rest,
      fallbackErrorMessage,
    );
    const whys = [made.refusedLines, refused?.body].filter(Boolean);
    return { ...made, refusedLines: whys.join(' ') || null };
  };

  return { createShoppingList, loading: create.sending || adding };
}
