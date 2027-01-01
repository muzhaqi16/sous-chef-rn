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
  type Landing,
  stillToBuy,
  takeOffOf,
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

  /** Adds them to the list again, and returns those that are on it, whole. */
  const addBack = async (
    listId: string,
    { name }: MoveTarget,
    landings: readonly Landing[],
  ): Promise<readonly Landing[]> => {
    const lines = landings.flatMap(landing => landing.lines);
    const refused = new Set<string>();
    const failure = await addLines(
      listId,
      lines,
      t('unboughtItems.notBroughtBack', { count: lines.length, name }),
      batch => batch.refused.forEach(id => refused.add(id)),
    );
    // A failure that names no line is of a request that never went out.
    const count = failure && refused.size === 0 ? lines.length : refused.size;
    if (count === 0) return landings;
    toastService.error(t('unboughtItems.notBroughtBack', { count, name }));
    return count === lines.length
      ? []
      : landings.filter(landing =>
          landing.lines.every(({ id }) => !refused.has(id)),
        );
  };

  /**
   * Puts the items back on the list, active again, and the other list as it
   * was. An item comes off the other one only once it is back, so none is ever
   * on neither. Whether all of it was done; what was not is said here.
   */
  const bringBack = async (
    listId: string,
    target: MoveTarget,
    moved: readonly Landing[],
  ): Promise<boolean> => {
    const landings = stillToBuy(moved);
    const back = await addBack(listId, target, landings);
    const { isWholeList, made, joined } = takeOffOf(target.id, back);
    let isDone = back.length === landings.length;
    if (target.isNew && isWholeList) {
      return (await deleteShoppingList(target.id)) && isDone;
    }
    if (made.length > 0) {
      isDone = (await removeLines(target.id, made)) && isDone;
    }
    for (const { id, before } of joined) {
      const isAsItWas = await editLine(
        id,
        before,
        { brand: '', store: '' },
        () => undefined,
      );
      isDone = isAsItWas && isDone;
    }
    return isDone;
  };

  return { completeAndMove, bringBack, busy: completing || creating };
}
