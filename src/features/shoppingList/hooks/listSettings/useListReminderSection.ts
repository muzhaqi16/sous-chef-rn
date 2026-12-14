import { useShoppingListReminder } from '#features/shoppingList/hooks/mutations/useShoppingListReminder';
import { toDateKey } from '#domain/dateKey';
import type { ListDetail } from '#entities/shoppingList/domain/shoppingList';

/** The list's reminder: a picked date sets it, the clear action removes it. */
export function useListReminderSection(
  listId: string | undefined,
  shoppingList: ListDetail | null,
) {
  const { setReminder, clearReminder } = useShoppingListReminder();
  return {
    reminderEnabled: shoppingList?.reminderEnabled ?? false,
    reminderDate: shoppingList?.reminderDate ?? null,
    handleSetReminderDate: (date: Date | null) => {
      if (listId && date) void setReminder(listId, toDateKey(date), true);
    },
    handleClearReminder: () => {
      if (listId) void clearReminder(listId);
    },
  };
}
