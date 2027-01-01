import type { WriteSettle } from '#apollo/pendingWrites/useLocalWrite';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { toDateKey } from '#domain/dateKey';
import type { Money } from '#domain/money';
import type { RepeatPattern } from '#entities/shoppingList/domain/shoppingList';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { currencyAmountInputOf } from '#entities/currency/moneyInput';
import { advanceRecurringDate } from '#features/shoppingList/utils/nextRecurringList';
import { useHeldListWrite } from './listWrites';
import { type LineMoved, linesMovedIn } from './unboughtMove';
import {
  cancelRecurringWrite,
  completeShoppingListWrite,
  createRecurringShoppingListWrite,
  deleteShoppingListReminderWrite,
  markShoppingListAsActiveWrite,
  markShoppingListAsDefaultWrite,
  markShoppingListAsTemplateWrite,
  updateShoppingListReminderWrite,
} from './localWrites';

// A list's own state. Each change shows on the list at once and is sent at the
// version the device holds as it sends; a list it does not hold fails unsent.
// Each resolves whether the change stands.

const stands = ({ status }: { status: SettleStatus }) => status !== 'failed';

export function useMarkListDefault(settle: WriteSettle) {
  const { send } = useHeldListWrite(markShoppingListAsDefaultWrite, settle);
  return async (listId: string) =>
    stands(
      await send(listId, list => ({
        input: { id: listId, version: list.version },
        fields: { isDefault: true },
      })),
    );
}

interface Completion {
  /** What was spent, in the list's currency; nothing is recorded without it. */
  totalCost?: Money | null;
  /** Now unless stated; null keeps the time the server recorded. */
  completedAt?: string | null;
}

export function useCompleteList(settle: WriteSettle) {
  const { send, sending } = useHeldListWrite(completeShoppingListWrite, settle);
  const sendCompletion = (
    listId: string,
    { totalCost, completedAt: statedAt }: Completion = {},
    moveUnboughtTo?: string,
  ) => {
    const completedAt =
      statedAt === undefined ? new Date().toISOString() : statedAt;
    const totalPrice = totalCost && currencyAmountInputOf(totalCost);
    return send(listId, list => ({
      input: {
        id: listId,
        version: list.version,
        completedAt,
        ...(totalPrice && { totalPrice }),
        ...(moveUnboughtTo && {
          moveUnboughtToShoppingListId: moveUnboughtTo,
        }),
      },
      fields: {
        status: ListStatus.Completed,
        completedAt,
        ...(totalPrice && {
          totalPrice: { __typename: 'CurrencyAmount', ...totalPrice },
          currencyCode: totalPrice.currencyCode,
        }),
      },
    }));
  };
  return {
    /** What was not bought stays on it. */
    complete: async (listId: string, completion?: Completion) =>
      stands(await sendCompletion(listId, completion)),
    /**
     * Moves what was not bought to the list `targetId`. Resolves what the
     * server answered for each line, none while it has yet to; null refused.
     */
    completeInto: async (
      listId: string,
      targetId: string,
    ): Promise<readonly LineMoved[] | null> => {
      const settled = await sendCompletion(listId, {}, targetId);
      return stands(settled) ? linesMovedIn(settled.data) : null;
    },
    sending,
  };
}

export function useReactivateList(settle: WriteSettle) {
  const { send, sending } = useHeldListWrite(
    markShoppingListAsActiveWrite,
    settle,
  );
  const reactivate = async (listId: string) =>
    stands(
      await send(listId, list => ({
        input: { id: listId, version: list.version },
        // What the shop cost goes with its completion, as the server clears it.
        fields: {
          status: ListStatus.Active,
          completedAt: null,
          totalPrice: null,
        },
      })),
    );
  return { reactivate, sending };
}

export function useMarkListTemplate(settle: WriteSettle) {
  const { send, sending } = useHeldListWrite(
    markShoppingListAsTemplateWrite,
    settle,
  );
  const markTemplate = async (listId: string, templateName: string) =>
    stands(
      await send(listId, list => ({
        input: { id: listId, version: list.version, templateName },
        fields: { status: ListStatus.Template, templateName },
      })),
    );
  return { markTemplate, sending };
}

/**
 * A list's schedule. Its next list is due on `nextRecurrenceOn` (`YYYY-MM-DD`),
 * else one period from the device's today, which is sent: left out, the server
 * counts from the day the write reaches it.
 */
export function useListSchedule(settle: WriteSettle) {
  const { send } = useHeldListWrite(createRecurringShoppingListWrite, settle);
  return async (
    listId: string,
    recurringPattern: RepeatPattern,
    recurringInterval: number,
    nextRecurrenceOn?: string,
  ) => {
    const schedule = {
      recurringPattern,
      recurringInterval,
      nextRecurrenceOn:
        nextRecurrenceOn ??
        toDateKey(
          advanceRecurringDate(recurringPattern, recurringInterval, new Date()),
        ),
    };
    return stands(
      await send(listId, list => ({
        input: { id: listId, version: list.version, ...schedule },
        fields: { isRecurring: true, ...schedule },
      })),
    );
  };
}

export function useCancelListSchedule(settle: WriteSettle) {
  const { send } = useHeldListWrite(cancelRecurringWrite, settle);
  return async (listId: string) =>
    stands(
      await send(listId, list => ({
        input: { id: listId, version: list.version },
        fields: { isRecurring: false },
      })),
    );
}

/** On `reminderOn`, a day as `YYYY-MM-DD`. */
export function useSetListReminder(settle: WriteSettle) {
  const { send } = useHeldListWrite(updateShoppingListReminderWrite, settle);
  return async (
    listId: string,
    reminderOn: string,
    isReminderEnabled: boolean,
  ) =>
    stands(
      await send(listId, list => ({
        input: {
          id: listId,
          version: list.version,
          reminderOn,
          isReminderEnabled,
        },
        fields: { isReminderEnabled, reminderOn },
      })),
    );
}

export function useClearListReminder(settle: WriteSettle) {
  const { send } = useHeldListWrite(deleteShoppingListReminderWrite, settle);
  return async (listId: string) =>
    stands(
      await send(listId, list => ({
        input: { id: listId, version: list.version },
        fields: { isReminderEnabled: false, reminderOn: null },
      })),
    );
}
