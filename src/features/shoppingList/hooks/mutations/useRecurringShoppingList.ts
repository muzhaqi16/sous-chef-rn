/**
 * All three are local-first. setRecurring / cancelRecurring are absolute sets
 * keyed by the list id. generateNext rolls the occurrence on the device: a copy
 * under minted ids, then the same `CreateRecurringShoppingList` that sets a
 * schedule, carrying the advanced pointer.
 */

import { useApolloClient } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import {
  UseRecurringShoppingList_ListFragmentDoc,
  type UseRecurringShoppingList_ListFragment,
} from './useRecurringShoppingList.generated';
import { nextRecurringList } from '#features/shoppingList/utils/nextRecurringList';
import { useCopyShoppingList } from './useCopyShoppingList';
import type { RecurringPattern } from '#graphql/generated/schemaTypes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { formatMonthDayYear } from '#utils/formatters/date';
import { toastService } from '#services/toastService';
import {
  cancelRecurringWrite,
  createRecurringShoppingListWrite,
} from '#features/shoppingList/offline/localWrites';
import { readListRow } from '#features/shoppingList/offline/readListRow';
import { usePreferredCurrency } from '#domain/money';

export function useRecurringShoppingList() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const currency = usePreferredCurrency();
  const setup = useLocalWrite(createRecurringShoppingListWrite, {
    fallback: t('shoppingListScreens.failedToSetRecurring'),
  });
  const cancel = useLocalWrite(cancelRecurringWrite, {
    fallback: t('shoppingListScreens.failedToCancelRecurring'),
  });
  const {
    loadSource,
    copyList,
    copying: generating,
  } = useCopyShoppingList(t('shoppingListScreens.failedToGenerateNext'));

  const setRecurring = async (
    id: string,
    pattern: RecurringPattern,
    interval: number,
  ): Promise<boolean> => {
    const settled = await setup.send(
      {
        input: { id, recurringPattern: pattern, recurringInterval: interval },
      },
      {
        entity: { __typename: 'ShoppingList', id },
        fields: {
          isRecurring: true,
          recurringPattern: pattern,
          recurringInterval: interval,
        },
      },
    );
    return settled.status !== 'failed';
  };

  const cancelRecurring = async (id: string): Promise<boolean> => {
    const settled = await cancel.send(
      { input: { id } },
      {
        entity: { __typename: 'ShoppingList', id },
        fields: { isRecurring: false },
      },
    );
    return settled.status !== 'failed';
  };

  const readRecurrence = (id: string) =>
    readListRow(id) ??
    client.cache.readFragment<UseRecurringShoppingList_ListFragment>({
      id: client.cache.identify({ __typename: 'ShoppingList', id }),
      fragment: UseRecurringShoppingList_ListFragmentDoc,
      fragmentName: 'useRecurringShoppingList_list',
      optimistic: true,
    });

  /** The next occurrence's list id, or null when it could not be rolled. */
  const generateNext = async (id: string): Promise<string | null> => {
    const recurrence = readRecurrence(id);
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
    const source = await loadSource(id);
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
    await advancePointer(id, recurrence, derived.nextRecurringDate);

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
   * Moves the source list's `nextRecurringDate` on. Both schedule fields are
   * nullable and the input's are not, so a list recurring without them keeps
   * its pointer rather than having one guessed for it. The server also stamps
   * `lastRecurredAt` here, which no client input reaches.
   */
  async function advancePointer(
    id: string,
    recurrence: Pick<
      UseRecurringShoppingList_ListFragment,
      'recurringPattern' | 'recurringInterval'
    >,
    nextRecurringDate: string,
  ) {
    const { recurringPattern, recurringInterval } = recurrence;
    if (recurringPattern == null || recurringInterval == null) return;

    await setup.send(
      {
        input: { id, recurringPattern, recurringInterval, nextRecurringDate },
      },
      {
        entity: { __typename: 'ShoppingList', id },
        fields: { nextRecurringDate },
      },
    );
  }

  return {
    setRecurring,
    cancelRecurring,
    generateNext,
    generating,
  };
}
