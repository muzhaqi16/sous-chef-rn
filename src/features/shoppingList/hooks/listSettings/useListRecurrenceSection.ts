import { useState } from 'react';
import { useTranslation } from '#i18n';
import { useRecurringShoppingList } from '#features/shoppingList/hooks/mutations/useRecurringShoppingList';
import type {
  ListDetail,
  RepeatPattern,
} from '#entities/shoppingList/domain/shoppingList';

interface ListRecurrenceOptions {
  listId: string | undefined;
  shoppingList: ListDetail | null;
  /** Runs the work under the screen's one saving flag, saying `failure` if it throws. */
  runSaving: (work: () => Promise<void>, failure: string) => Promise<void>;
  openList: (id: string) => void;
}

/** Whether the list repeats, on what pattern, and its next copy. */
export function useListRecurrenceSection({
  listId,
  shoppingList,
  runSaving,
  openList,
}: ListRecurrenceOptions) {
  const { t } = useTranslation('shoppingList');
  const [showPatternPicker, setShowPatternPicker] = useState(false);
  const {
    setRecurring,
    cancelShoppingListRecurrence,
    generateNext,
    generating,
  } = useRecurringShoppingList();

  const patternLabel = (pattern: RepeatPattern | null): string => {
    switch (pattern) {
      case 'DAILY':
        return t('shoppingListScreens.patternDaily');
      case 'WEEKLY':
        return t('shoppingListScreens.patternWeekly');
      case 'BIWEEKLY':
        return t('shoppingListScreens.patternBiweekly');
      case 'MONTHLY':
        return t('shoppingListScreens.patternMonthly');
      case 'CUSTOM':
        return t('shoppingListScreens.patternCustom');
      case null:
      default:
        return t('shoppingListScreens.patternNone');
    }
  };

  return {
    isRecurring: shoppingList?.isRecurring ?? false,
    recurringPattern: shoppingList?.recurringPattern ?? null,
    nextRecurringDate: shoppingList?.nextRecurringDate ?? null,
    patternLabel,
    showPatternPicker,
    setShowPatternPicker,
    // Interval defaults to 1; custom intervals are not exposed here.
    handleSelectPattern: (pattern: RepeatPattern) => {
      setShowPatternPicker(false);
      if (listId) void setRecurring(listId, pattern, 1);
    },
    handleStopRecurring: () => {
      if (listId) void cancelShoppingListRecurrence(listId);
    },
    handleGenerateNext: () => {
      if (!listId) return;
      void runSaving(async () => {
        const newListId = await generateNext(listId);
        if (newListId) openList(newListId);
      }, t('shoppingListScreens.failedToGenerateNext'));
    },
    generating,
  };
}
