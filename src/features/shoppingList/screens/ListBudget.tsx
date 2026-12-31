import React from 'react';
import type { StaticScreenProps } from '@react-navigation/native';
import { useTranslation } from '#i18n';
import { SubScreen } from '#components/templates/SubScreen';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { CostSummary } from '#features/shoppingList/components/listBudget/CostSummary';
import { ListSavingsSection } from '#features/shoppingList/components/listBudget/ListSavingsSection';
import { ListPriceSettings } from '#features/shoppingList/components/listBudget/ListPriceSettings';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useListBudget } from '#features/shoppingList/hooks/useListBudget';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';

/**
 * A list's money on a screen of its own, answers first: what is left to buy
 * costs and what that leaves of the budget, then what other stores would
 * save, then the budget, store and price asks. Each control saves itself.
 */
const ListBudgetContent: React.FC<StaticScreenProps<{ listId: string }>> = ({
  route,
}) => {
  useScreenTransition('ListBudget');
  const { listId } = route.params;
  const { t } = useTranslation('shoppingList');
  const budget = useListBudget(listId);
  const { list } = budget;

  return (
    <SubScreen
      title={t('labels.budgetAndPrices')}
      state={{ value: budget.state, onRetry: budget.retry }}
      testID={shoppingListTestIDs.listBudgetScreen}
    >
      {list ? (
        <>
          <CostSummary
            budgetAmount={list.budget}
            totalCost={budget.spent}
            costToGo={budget.costToGo}
            canEdit={budget.canEdit}
          />
          <ListSavingsSection listId={listId} homeId={list.homeId ?? null} />
          <ListPriceSettings
            currency={list.budget?.currencyCode ?? list.currencyCode}
            budgetAmount={list.budget?.amount ?? null}
            store={list.targetStore}
            isPriceTrackingEnabled={list.tracksPrices}
            canEdit={budget.canEdit}
            onBudgetDone={budget.saveBudget}
            onPickStore={budget.pickStore}
            onPriceTrackingChange={budget.setPriceTracking}
          />
        </>
      ) : null}
    </SubScreen>
  );
};

export const ListBudget: typeof ListBudgetContent = props => {
  const { t } = useTranslation('shoppingList');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('labels.budgetAndPrices'), back: goBack }}
      testID={shoppingListTestIDs.listBudgetScreen}
    >
      <ListBudgetContent {...props} />
    </HeldDataGate>
  );
};
