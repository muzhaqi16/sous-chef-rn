import { useRowList } from '#features/shoppingList/offline/useRowListReads';
import { useTranslation } from '#i18n';
import { useUser } from '#store/useAppStore';
import { useDataState } from '#hooks/app/useDataState';
import { toastService } from '#services/toastService';
import { parseMoneyInput } from '#utils/validation/common';
import { useEditList } from '#features/shoppingList/offline/listWrites';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';
import { useListCostToGo } from '#features/shoppingList/hooks/useListCostToGo';

/**
 * A list's money for Budget & prices, as the device holds it so it shows offline,
 * and the writes the screen's controls make, each saving itself local-first.
 */
export function useListBudget(listId: string) {
  const { t } = useTranslation('shoppingList');
  const user = useUser();
  const { list, loading, refetch } = useRowList(listId);

  const costToGo = useListCostToGo(listId);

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

  /** Saves a changed limit, which empty text clears; unreadable text is none. */
  const saveBudget = (input: string) => {
    const amount = parseMoneyInput(input);
    if (!list || amount === undefined) return;
    if (amount === (list.budget?.amount ?? null)) return;
    void edit
      .setBudget(listId, amount)
      .then(unsaved(t('errors.saveSettingsFailed')));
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
    /** The total the list records, else what its bought lines cost. */
    spent: list?.totalCost ?? costToGo?.spent ?? null,
    /** The API's EDIT: the owner, a home's MEMBER and above, a collaborator holding canEdit. */
    canEdit: permissions.canEditList,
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
