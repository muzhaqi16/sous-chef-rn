import type { WriteSettle } from '#apollo/pendingWrites/useLocalWrite';
import type { SettleStatus } from '#apollo/utils/settleMutation';
import { toDateKey } from '#domain/dateKey';
import type { Money } from '#domain/money';
import type { RepeatPattern } from '#entities/shoppingList/domain/shoppingList';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { currencyAmountInputOf } from '#entities/currency/moneyInput';
import { advanceRecurringDate } from '#features/shoppingList/utils/nextRecurringList';
import { useHeldListWrite } from './listWrites';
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

const stands = (status: SettleStatus) => status !== 'failed';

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

/** `totalCost` is in the list's currency. */
export function useCompleteList(settle: WriteSettle) {
  const { send, sending } = useHeldListWrite(completeShoppingListWrite, settle);
  const complete = async (listId: string, totalCost?: Money) => {
    const completedAt = new Date().toISOString();
    const totalPrice = totalCost && currencyAmountInputOf(totalCost);
    return stands(
      await send(listId, list => ({
        input: {
          id: listId,
          version: list.version,
          completedAt,
          ...(totalPrice && { totalPrice }),
        },
        fields: {
          status: ListStatus.Completed,
          completedAt,
          ...(totalPrice && {
            totalPrice: { __typename: 'CurrencyAmount', ...totalPrice },
            currencyCode: totalPrice.currencyCode,
          }),
        },
      })),
    );
  };
  return { complete, sending };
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
        fields: { status: ListStatus.Active, completedAt: null },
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

/** A list's schedule: set, or its next occurrence moved on to `nextRecurrenceOn`. */
export function useListSchedule(settle: WriteSettle) {
  const { send } = useHeldListWrite(createRecurringShoppingListWrite, settle);
  const schedule = async (
    listId: string,
    recurringPattern: RepeatPattern,
    recurringInterval: number,
  ) =>
    stands(
      await send(listId, list => ({
        input: {
          id: listId,
          version: list.version,
          recurringPattern,
          recurringInterval,
        },
        fields: {
          isRecurring: true,
          recurringPattern,
          recurringInterval,
          // The day the server names when the write names none.
          nextRecurrenceOn: toDateKey(
            advanceRecurringDate(
              recurringPattern,
              recurringInterval,
              new Date(),
            ),
          ),
        },
      })),
    );
  /** `nextRecurrenceOn` is a day, `YYYY-MM-DD`. */
  const advance = async (
    listId: string,
    recurringPattern: RepeatPattern,
    recurringInterval: number,
    nextRecurrenceOn: string,
  ) =>
    stands(
      await send(listId, list => ({
        input: {
          id: listId,
          version: list.version,
          recurringPattern,
          recurringInterval,
          nextRecurrenceOn,
        },
        fields: { nextRecurrenceOn },
      })),
    );
  return { schedule, advance };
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
