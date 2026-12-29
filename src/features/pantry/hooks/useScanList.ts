import { refusalText } from '#apollo/utils/settleMutation';
import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import {
  addPackage,
  answerBarcode,
  chooseFor,
  markRefused,
  isWaitingFor,
  markSent,
  scanTotals,
  setCount,
  startedAfresh,
  withoutLanded,
  withoutRow,
  withRowBack,
  type ListedBarcode,
  type ListedChoices,
  type ListedProduct,
  type ListedRefusal,
  type ScanList,
} from '#features/pantry/domain/scanList';
import {
  isAddWaiting,
  refusedAddsNow,
  useRefusedAdds,
  type RefusedAdd,
} from '#features/pantry/offline/refusedAdds';
import {
  changeScanList,
  scanListNow,
  usePantryScanList,
} from '#features/pantry/store/scanListStore';
import { useTranslation } from '#i18n';
import { generateEntityId } from '#utils/generateEntityId';

// The rows whose save has not settled; past that, the queue holds the ones that
// wait to be sent.
const sending = new Set<string>();

/**
 * The packages scanned for a pantry and not saved yet. A row saved while
 * offline leaves at once; one the server then refuses is in the list again,
 * with its reason.
 */
export function useScanList(pantryId: string | undefined) {
  const { t } = useTranslation('pantry');
  const list = usePantryScanList(pantryId);
  const refused = useRefusedAdds();

  const reasonOf = (add: RefusedAdd): ListedRefusal => ({
    reason: refusalText(add, t('errors.addItemFailedRetry')),
    ...(add.field ? { field: add.field } : {}),
  });

  const rows = list.rows.flatMap((row): ListedProduct[] => {
    if (!row.isSent) return [row];
    const add = refused.get(row.id);
    return add ? [{ ...row, refusal: reasonOf(add) }] : [];
  });

  /**
   * Makes a change on the list as it stands: a row refused after waiting is
   * taken back from the queue before anything touches it.
   */
  const change = (make: (current: ScanList) => ScanList) => {
    if (!pantryId) return;
    const adds = refusedAddsNow();
    const back = scanListNow(pantryId).rows.filter(
      row => row.isSent && adds.has(row.id),
    );
    changeScanList(pantryId, current =>
      startedAfresh(
        make(
          withoutLanded(
            back.reduce((next, row) => {
              const add = adds.get(row.id);
              return add ? markRefused(next, row, reasonOf(add)) : next;
            }, current),
            id => sending.has(id) || isAddWaiting(id),
          ),
        ),
      ),
    );
    back.forEach(row => adds.get(row.id)?.forget());
  };

  /** Takes a product out; what it returns puts it back where it stood. */
  const takeOut = (id: string) => {
    if (!pantryId) return () => undefined;
    change(current => current);
    const before = scanListNow(pantryId);
    const row = before.rows.find(each => each.id === id);
    change(current => withoutRow(current, id));
    return () => {
      if (row) change(current => withRowBack(current, row, before));
    };
  };

  return {
    rows,
    totals: scanTotals(rows),
    storageState: list.storageState,
    lastRead: list.lastRead,
    /** Counts one more package. */
    add: (barcode: Pick<ListedBarcode, 'value' | 'format'>) =>
      change(current => addPackage(current, barcode, generateEntityId())),
    /** Keeps what a lookup answered for a barcode; whether the list still waited for it. */
    answer: (
      value: string,
      answer: NonNullable<ListedBarcode['answer']>,
    ): boolean => {
      if (!pantryId || !isWaitingFor(scanListNow(pantryId), value)) {
        return false;
      }
      change(current => answerBarcode(current, value, answer));
      return true;
    },
    setCount: (id: string, count: number) =>
      change(current => setCount(current, id, count)),
    choose: (id: string, count: number, choices: ListedChoices) =>
      change(current => chooseFor(current, id, count, choices)),
    keepIn: (storageState: StorageState | null) =>
      change(current => ({ ...current, storageState })),
    takeOut,
    /** Being saved: the rows leave, and one the server refuses comes back. */
    send: (ids: readonly string[]) => {
      ids.forEach(id => sending.add(id));
      change(current => ids.reduce(markSent, current));
    },
    /** What became of a row being saved: refused, or added here at least. */
    settle: (id: string, refusal: ListedRefusal | null) => {
      if (refusal) {
        // Marked while still held: a change drops a saved row nothing holds.
        change(current => {
          const row = current.rows.find(each => each.id === id);
          return row ? markRefused(current, row, refusal) : current;
        });
      }
      sending.delete(id);
      if (!refusal) change(current => current);
    },
    /** Lets go of every product not saved. */
    discard: () =>
      change(current => ({
        ...current,
        rows: current.rows.filter(row => row.isSent),
      })),
  };
}
