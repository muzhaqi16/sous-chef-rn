import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslateFn } from '#i18n';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState } from '#hooks/app/useDataState';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { formatRelativeToNow } from '#utils/formatters/date';
import { StoreRow } from '#features/catalog/ui/StoreRow';
import {
  useListSavings,
  type SavingsStore,
} from '#features/shoppingList/hooks/useListSavings';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { RowGroup } from '#components/atoms/RowGroup';

/** The list's store; else not enough prices; else the saving, or none. */
const statusOf = (
  store: SavingsStore,
  t: TranslateFn<'shoppingList'>,
): string | null => {
  if (store.isTarget) return t('listSavings.listStore');
  if (store.total === null) return t('listSavings.notEnoughPrices');
  const { saving } = store;
  if (!saving) return null;
  const count = saving.coveredLines;
  if (saving.kind === 'aboutTheSame') {
    return t('listSavings.aboutTheSameOnItems', { count });
  }
  const { amount } = saving;
  return saving.kind === 'save'
    ? t('listSavings.saveOnItems', { amount, count })
    : t('listSavings.moreOnItems', { amount, count });
};

/**
 * Could you save? The list at its store and the household's usual stores:
 * each store's total for the unbought lines, and what it saves against the
 * list's store, as the server judged them. A store opens its item view.
 * Offline it shows the last answer, saying when it was given.
 */
export const ListSavingsSection: React.FC<{
  listId: string;
  homeId: string | null;
}> = ({ listId, homeId }) => {
  const { t } = useTranslation('shoppingList');
  const readingSystem = useReadingSystem();
  const { toUsualStores, toStoreSavingsItems } = useAppNavigation();
  const { offered, savings, loading, failed, retry } = useListSavings(listId);
  // The section's states are the app's own: a read it cannot make offline
  // says so, and a failed one offers to try again.
  const state = useDataState({
    loading,
    error: failed,
    hasResult: !!savings,
    isEmpty: savings?.stores.length === 0,
  });

  const body = () => {
    if (!savings || state !== 'ready') {
      return (
        <DataStateView
          state={state}
          onRetry={retry}
          empty={{ title: t('listSavings.empty') }}
          testID={shoppingListTestIDs.listSavingsState}
        />
      );
    }
    return (
      <RowGroup>
        {savings.stores.map(store => {
          const status = statusOf(store, t);
          return (
            <StoreRow
              key={store.option.key}
              option={store.option}
              readingSystem={readingSystem}
              detail={store.standIn ?? undefined}
              status={
                status
                  ? {
                      tone: store.saving?.kind === 'save' ? 'info' : 'neutral',
                      text: status,
                    }
                  : undefined
              }
              trailing={
                store.total ? (
                  <Text role="bodyStrong">{store.total}</Text>
                ) : undefined
              }
              onPress={() => {
                toStoreSavingsItems({ listId, storeKey: store.option.key });
              }}
              testID={shoppingListTestIDs.listSavingsStore(store.option.key)}
            />
          );
        })}
      </RowGroup>
    );
  };

  if (!offered) return null;

  return (
    <View style={styles.section} testID={shoppingListTestIDs.listSavings}>
      <Text role="bodyStrong">{t('listSavings.title')}</Text>
      {/* The last answer stands while a new one cannot be had. */}
      {failed && savings ? (
        <Text role="caption" tone="tertiary">
          {t('listSavings.pricesAsOf', {
            age: formatRelativeToNow(new Date(savings.answeredAt)),
          })}
        </Text>
      ) : null}
      <View>{body()}</View>
      <Button
        variant="ghost"
        size="small"
        title={t('usualStores.title')}
        onPress={() => {
          toUsualStores({ homeId });
        }}
        testID={shoppingListTestIDs.listSavingsYourStores}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  section: {
    gap: theme.layout.stackGap,
  },
}));
