import type { ListDetail } from '#entities/shoppingList/domain/shoppingList';
import { useCompleteShoppingList } from '#features/shoppingList/hooks/mutations/useCompleteShoppingList';
import { useDeleteShoppingList } from '#features/shoppingList/hooks/mutations/useDeleteShoppingList';
import { useAddShoppingRows } from '#features/shoppingList/hooks/useAddShoppingRows';
import { useCreateShoppingList } from '#features/shoppingList/hooks/useCreateShoppingList';
import { useRemoveListLines } from '#features/shoppingList/offline/listWrites';
import { showListAgain } from '#features/shoppingList/offline/shownList';
import {
  beforeMove,
  isListEmpty,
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
  /** The viewer may take items off it, as Undo does. */
  readonly canRemoveItems: boolean;
}

type CompletedList = Pick<ListDetail, 'id' | 'name' | 'homeId'>;

/** Completes a list with its unbought items moved to another, and puts them back. */
export function useUnboughtMove() {
  const { t } = useTranslation('shoppingList');
  const { completeListInto, completing } = useCompleteShoppingList();
  const { createShoppingList, loading: creating } = useCreateShoppingList(
    t('shoppingListScreens.failedToComplete'),
  );
  const { addLines } = useAddShoppingRows();
  const { removeUnchanged } = useRemoveListLines({
    refused: t('unboughtItems.notTakenOff'),
  });
  const { deleteIfEmpty } = useDeleteShoppingList();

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
    const answered = await completeListInto(listId, targetId);
    return answered && unboughtMoveSince(before, answered);
  };

  /** Deletes the list made for the move; whether it went. What others put on it keeps it. */
  const takeBackNew = async ({ id }: MoveTarget): Promise<boolean> =>
    isListEmpty(id) && (await deleteIfEmpty(id));

  /**
   * Both lists change at once: the completion waits for a new one's create on
   * its way. Null once refused and said, with the list shown again as it was.
   */
  const completeAndMove = async (
    list: CompletedList,
    target: MoveTarget,
  ): Promise<UnboughtMove | null> => {
    const makes = target.isNew ? makeTarget(list, target) : true;
    const completes = completeInto(list.id, target.id);
    const stands = await makes;
    const went = await completes;
    if (stands && went) return went;
    showListAgain(list.id);
    if (stands && target.isNew && !(await takeBackNew(target))) {
      toastService.info(t('unboughtItems.newListKept'));
    }
    return null;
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
   * Puts the items back on the list, active again, and takes off the other one
   * only the lines the move put there, or all of it where the move made it. An
   * item comes off it only once it is back, so none is ever on neither. What
   * else there is to say; null where some of it failed, which is said here.
   */
  const bringBack = async (
    listId: string,
    target: MoveTarget,
    moved: readonly Landing[],
  ): Promise<readonly string[] | null> => {
    const landings = stillToBuy(moved);
    const back = await addBack(listId, target, landings);
    const { made, kept } = takeOffOf(target.id, back);
    // One changed since in a way this device has yet to see stays as well.
    const changed = await removeUnchanged(target.id, made);
    if (back.length < landings.length || changed === null) return null;
    const count = kept + changed;
    if (count > 0) {
      return [t('unboughtItems.alsoKept', { count, name: target.name })];
    }
    return target.isNew && !(await takeBackNew(target))
      ? [t('unboughtItems.newListKept')]
      : [];
  };

  return { completeAndMove, bringBack, busy: completing || creating };
}
