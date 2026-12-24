/**
 * All three are local-first. setRecurring / cancelShoppingListRecurrence are absolute sets
 * keyed by the list id. generateNext rolls the occurrence on the device: a copy
 * under minted ids, then the same `UpdateShoppingListRecurrence` that sets a
 * schedule, carrying the advanced pointer.
 */

import { useTranslation } from '#i18n';
import { nextRecurringList } from '#features/shoppingList/utils/nextRecurringList';
import { useCopyShoppingList } from './useCopyShoppingList';
import type { RepeatPattern } from '#entities/shoppingList/domain/shoppingList';
import {
  useCancelListSchedule,
  useListSchedule,
} from '#features/shoppingList/offline/listStateWrites';
import { formatMonthDayYear } from '#utils/formatters/date';
import { toastService } from '#services/toastService';
import { readListRow } from '#features/shoppingList/offline/readListRow';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

export function useRecurringShoppingList() {
  const { t } = useTranslation('shoppingList');
  const currency = usePreferredCurrency();
  const setup = useListSchedule({
    fallback: t('shoppingListScreens.failedToSetRecurring'),
  });
  const cancelShoppingListRecurrence = useCancelListSchedule({
    fallback: t('shoppingListScreens.failedToCancelRecurring'),
  });
  const {
    loadSource,
    copyList,
    copying: generating,
  } = useCopyShoppingList(t('shoppingListScreens.failedToGenerateNext'));

  const setRecurring = (
    id: string,
    pattern: RepeatPattern,
    interval: number,
  ): Promise<boolean> => setup.schedule(id, pattern, interval);

  /** The next occurrence's list id, or null when it could not be rolled. */
  const generateNext = async (id: string): Promise<string | null> => {
    const recurrence = readListRow(id);
    if (!recurrence) {
      toastService.error(t('shoppingListScreens.copySourceNotLoaded'));
      return null;
    }
    // The same refusal the server raises on `id`, made before anything is
    // written rather than after a round trip.
    if (!recurrence.isRecurring) {
      toastService.error(t('shoppingListScreens.notRecurring'));
      return null;
    }
    const source = loadSource(id);
    if (!source) return null;

    const derived = nextRecurringList(source, {
      pattern: recurrence.recurringPattern,
      interval: recurrence.recurringInterval,
      currency,
      name: t('shoppingListScreens.recurringListName', {
        name: source.name,
        date: formatMonthDayYear(new Date()),
      }),
    });

    // Copy FIRST, advance the pointer after. The server claims the pointer
    // first so a lost race creates nothing; here there is no race to lose, and
    // a create that never happened must not move the schedule past it.
    const listId = await copyList(derived);
    if (!listId) return null;

    // The occurrence is the list, not its lines: refused lines are already
    // taken back and reported, and holding the pointer would roll it twice.
    await advancePointer(id, recurrence, derived.nextRecurrenceOn);

    if (derived.skipped.length > 0) {
      toastService.info(
        t('shoppingListScreens.copyLinesSkipped', {
          count: derived.skipped.length,
        }),
      );
    }
    return listId;
  };

  /**
   * Moves the source list's `nextRecurrenceOn` on. Both schedule fields are
   * nullable and the input's are not, so a list recurring without them keeps
   * its pointer rather than having one guessed for it. The server also stamps
   * `lastRecurredAt` here, which no client input reaches.
   */
  async function advancePointer(
    id: string,
    recurrence: {
      recurringPattern: RepeatPattern | null;
      recurringInterval: number | null;
    },
    nextRecurrenceOn: string,
  ) {
    const { recurringPattern, recurringInterval } = recurrence;
    if (recurringPattern == null || recurringInterval == null) return;

    await setup.advance(
      id,
      recurringPattern,
      recurringInterval,
      nextRecurrenceOn,
    );
  }

  return {
    setRecurring,
    cancelShoppingListRecurrence,
    generateNext,
    generating,
  };
}
