import { useRowList } from '#features/shoppingList/offline/useRowListReads';
import { useTranslation } from '#i18n';
import { useUser } from '#store/useAppStore';
import { useDataState } from '#hooks/data/useDataState';
import { toastService } from '#services/toastService';
import { parseDecimalInput } from '#utils/parseDecimalInput';
import { useEditList } from '#features/shoppingList/offline/listWrites';
import { listOwnershipOf } from '#features/shoppingList/utils/ownershipHelpers';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useListCostToGo } from '#features/shoppingList/hooks/useListCostToGo';

/** What finishing the budget field did: `invalid` is reported on the field. */
export type BudgetSaveOutcome = 'saved' | 'unchanged' | 'invalid';

/** A typed limit as the API takes it: empty clears it, a non-number is NaN. */
const budgetOf = (input: string): number | null =>
  input.trim() === '' ? null : parseDecimalInput(input);

/** A limit the list can take: empty, or a number from zero up. */
export const isBudgetInput = (input: string): boolean => {
  const amount = budgetOf(input);
  return amount === null || (!Number.isNaN(amount) && amount >= 0);
};

/**
 * A list's money for Budget & prices, as the device holds it so it shows offline,
 * and the writes the screen's controls make, each saving itself local-first.
 */
export function useListBudget(listId: string) {
  const { t } = useTranslation();
  const user = useUser();
  const { list, loading, refetch } = useRowList(listId);

  const costToGo = useListCostToGo(listId);

  const isOwner =
    listOwnershipOf(
      listId,
      list ? { ownerships: list.ownerships } : null,
      user?.id,
    ) === 'owner';
  const permissions = useShoppingListPermissions(list, user?.id);
  const state = useDataState({
    loading,
    hasResult: !!list,
    isEmpty: false,
  });

  const edit = useEditList();
  /** Says a change that did not stand was not saved. */
  const unsaved = (message: string) => (stands: boolean) => {
    if (!stands) toastService.error(message);
  };

  const saveBudget = (input: string): BudgetSaveOutcome => {
    if (!isBudgetInput(input)) return 'invalid';
    const amount = budgetOf(input);
    if (!list || amount === (list.budgetAmount?.amount ?? null)) {
      return 'unchanged';
    }
    void edit
      .setBudget(listId, amount)
      .then(unsaved(t('errors.saveSettingsFailed')));
    return 'saved';
  };

  const pickStore = (store: { id: string; name: string } | null) => {
    if (store?.id === list?.targetStore?.id) return;
    void edit
      .pickStore(listId, store)
      .then(unsaved(t('errors.saveSettingsFailed')));
  };

  return {
    list,
    /** Null until the unbought lines are read. */
    costToGo,
    /** The API's EDIT: the owner, a home's MEMBER and above, a collaborator holding canEdit. */
    canEdit: isOwner || permissions.canEditList,
    state,
    retry: () => {
      void refetch();
    },
    saveBudget,
    pickStore,
    setPriceTracking: (value: boolean) => {
      void edit
        .setPriceTracking(listId, value)
        .then(unsaved(t('shoppingListScreens.failedToSetPriceTracking')));
    },
  };
}
