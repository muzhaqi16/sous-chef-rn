import type { ListDetail } from '#entities/shoppingList/domain/shoppingList';
import { useCompleteShoppingList } from '#features/shoppingList/hooks/mutations/useCompleteShoppingList';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import {
  useEditLineFields,
  useRemoveListLines,
} from '#features/shoppingList/offline/listWrites';
import {
  beforeMove,
  type MoveUndo,
  type UnboughtMove,
  unboughtMoveSince,
} from '#features/shoppingList/offline/unboughtMove';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

/** The list a completed one's unbought items go to. */
export interface MoveTarget {
  readonly id: string;
  readonly name: string;
  /** Made for them, under `id`. */
  readonly isNew: boolean;
}

type CompletedList = Pick<ListDetail, 'id' | 'name' | 'homeId'>;

/** Completes a list with its unbought items moved to another, and puts them back. */
export function useUnboughtMove() {
  const { t } = useTranslation('shoppingList');
  const { completeList, completing } = useCompleteShoppingList();
  const { createShoppingList, loading: creating } = useCreateShoppingList(
    t('shoppingListScreens.failedToComplete'),
  );
  const { deleteShoppingList } = useDeleteShoppingList();
  const { addLines } = useAddShoppingRows();
  const { removeLines } = useRemoveListLines({
    refused: t('unboughtItems.notTakenOff'),
  });
  const editLine = useEditLineFields();

  /** Whether the new list stands; a refusal is said here. */
  const makeTarget = async (
    { homeId }: CompletedList,
    { id, name }: MoveTarget,
  ): Promise<boolean> => {
    const created = await createShoppingList({ name, homeId }, [], id);
    if (created.status === 'created') return true;
    toastService.error(created.body);
    return false;
  };

  const completeInto = async (
    listId: string,
    targetId: string,
  ): Promise<UnboughtMove | null> => {
    const before = beforeMove(listId, targetId);
    const completed = await completeList(listId, { moveUnboughtTo: targetId });
    return completed ? unboughtMoveSince(before) : null;
  };

  /**
   * Both lists change at once: the completion waits for a new one's create on
   * its way. Null once refused and said, both lists as they were.
   */
  const completeAndMove = async (
    list: CompletedList,
    target: MoveTarget,
  ): Promise<UnboughtMove | null> => {
    if (!target.isNew) return completeInto(list.id, target.id);
    const makes = makeTarget(list, target);
    const completes = completeInto(list.id, target.id);
    const made = await makes;
    const went = await completes;
    if (made && !went) await deleteShoppingList(target.id);
    return made ? went : null;
  };

  /**
   * Puts the items back on the list, active again, and the other list as it
   * was. Whether they are back; if not, they stay where they went.
   */
  const bringBack = async (
    listId: string,
    target: MoveTarget,
    { lines, made, joined }: MoveUndo,
  ): Promise<boolean> => {
    const failed = t('unboughtItems.notBroughtBack', { name: target.name });
    if (await addLines(listId, lines, failed)) {
      toastService.error(failed);
      return false;
    }
    if (target.isNew) {
      await deleteShoppingList(target.id);
      return true;
    }
    if (made.length > 0) await removeLines(target.id, made);
    for (const { id, before } of joined) {
      await editLine(id, before, { brand: '', store: '' }, () => undefined);
    }
    return true;
  };

  return { completeAndMove, bringBack, busy: completing || creating };
}
