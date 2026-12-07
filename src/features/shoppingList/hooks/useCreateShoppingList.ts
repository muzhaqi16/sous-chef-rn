/**
 * Local-first: the list is held under the minted id until the server answers;
 * the caller's own replay converges on it, and an id another account holds
 * answers CONFLICT, which drops it and reports it.
 * The first 50 lines it is made with ride the create and show with it.
 */

import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import type { NewShoppingList } from '#entities/shoppingList/domain/shoppingList';
import type { LocalShoppingListItem } from '#entities/shoppingList/items';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { createShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import {
  firstWrite,
  newLines,
  newListWrite,
  type NewListWrite,
} from '#features/shoppingList/offline/newLines';
import type { BatchAddShoppingListItemInput } from '#graphql/generated/schemaTypes';
import { useUser } from '#store/useAppStore';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { generateEntityId } from '#utils/generateEntityId';

/** Lines built as the create sends them, each with the row it shows under the new list. */
export interface StartingLines<TItem extends BatchAddShoppingListItemInput> {
  items: readonly TItem[];
  rowOf: (line: TItem, listId: string) => LocalShoppingListItem | null;
}

/** The created list: the server's when it answered, the local one when queued. */
export type CreateShoppingListOutcome<TItem = never> =
  | {
      status: 'created';
      shoppingList: { id: string; name: string };
      /** Built lines past what one create carries, for the caller's batch adds. */
      unsent: TItem[];
      /** Why lines past the first 50 were refused; the list stands without them. */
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
        unsent: [],
        refusedLines: null,
      };
    }
    // Queued: the local list stands and the create replays under the same id.
    if (user) {
      return {
        status: 'created',
        shoppingList: { id, name },
        unsent: [],
        refusedLines: null,
      };
    }
    return { status: 'failed', body: fallbackErrorMessage };
  };

  const createShoppingList = async <
    TItem extends BatchAddShoppingListItemInput = never,
  >(
    list: NewShoppingList,
    lines: readonly NewListLine[] | StartingLines<TItem> = [],
  ): Promise<CreateShoppingListOutcome<TItem>> => {
    const id = generateEntityId();
    if ('rowOf' in lines) {
      const { items, rowOf } = lines;
      const { carried, rest } = firstWrite(items);
      const made = await send(
        list.name,
        id,
        newListWrite(list, id, owner, {
          items: carried,
          rowOf: line => rowOf(line, id),
        }),
      );
      return made.status === 'failed' ? made : { ...made, unsent: rest };
    }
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
    return { ...made, refusedLines: refused?.body ?? null };
  };

  return { createShoppingList, loading: create.sending || adding };
}
