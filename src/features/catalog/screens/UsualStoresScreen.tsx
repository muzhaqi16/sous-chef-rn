import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import type { StaticScreenProps } from '@react-navigation/native';
import { useTranslation, type TranslateFn, type TranslationKey } from '#i18n';
import { SubScreen } from '#components/templates/SubScreen';
import { deleteAction } from '#components/organisms/SwipeableItem/commonActions';
import type { SwipeAction } from '#components/organisms/SwipeableItem/types';
import { useDataState } from '#hooks/app/useDataState';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { useScreenTransition } from '#hooks/performance/useScreenTransition';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { toastService } from '#services/toastService';
import { formatMonthDay } from '#utils/formatters/date';
import { storeChoiceName } from '#domain/stores';
import type { UsualStoreSource } from '#entities/store/domain/store';
import {
  useUsualStores,
  type UsualStoreRow,
} from '#features/catalog/hooks/useUsualStores';
import { useUsualStoreWrites } from '#features/catalog/hooks/useUsualStoreWrites';
import { StoreList } from '#features/catalog/ui/StoreList';
import { StoreRow } from '#features/catalog/ui/StoreRow';
import { catalogTestIDs } from '#features/catalog/testIDs';

const ADDED_VIA: Record<UsualStoreSource, TranslationKey<'catalog'>> = {
  RECEIPT: 'usualStores.addedViaReceipt',
  PURCHASE: 'usualStores.addedViaPurchase',
  LIST_STORE: 'usualStores.addedViaListStore',
  PICKED: 'usualStores.addedViaPicked',
};

/** Pinned; else not compared; else how it came and when it was last used. */
const statusOf = (row: UsualStoreRow, t: TranslateFn<'catalog'>): string => {
  if (row.isPinned) return t('usualStores.pinned');
  if (!row.compared) return t('usualStores.notCompared');
  return [
    t(ADDED_VIA[row.addedVia]),
    row.lastUsedAt &&
      t('usualStores.lastUsed', {
        date: formatMonthDay(new Date(row.lastUsedAt)),
      }),
  ]
    .filter(part => typeof part === 'string')
    .join(' · ');
};

/**
 * The stores a household shops at, which its price comparisons use. Every
 * member sees the same list and can pin or remove a store, or add one.
 */
type UsualStoresScreenProps = StaticScreenProps<{ homeId: string | null }>;

const UsualStoresContent: React.FC<UsualStoresScreenProps> = ({ route }) => {
  useScreenTransition('UsualStoresScreen');
  const { t } = useTranslation('catalog');
  const { homeId } = route.params;
  const { toStorePicker } = useAppNavigation();
  const { stores, loading, refetch } = useUsualStores(homeId);
  const writes = useUsualStoreWrites(homeId);
  const readingSystem = useReadingSystem();
  const state = useDataState({
    loading,
    hasResult: !!stores,
    isEmpty: stores?.length === 0,
  });
  const addStore = () => {
    toStorePicker({ homeId });
  };

  const remove = (row: UsualStoreRow) => {
    void writes.remove(row.choice);
    toastService.success(
      t('usualStores.removed', { name: storeChoiceName(row.choice, t) }),
      {
        action: {
          label: t('labels.undo'),
          onPress: () => {
            void writes.add(row.choice);
          },
        },
      },
    );
  };

  return (
    <SubScreen
      title={t('usualStores.title')}
      actions={[
        {
          icon: 'add',
          accessibilityLabel: t('usualStores.addStore'),
          onPress: addStore,
          testID: catalogTestIDs.usualStoresAdd,
        },
      ]}
      scroll="list"
      gutter="none"
      // The list starts the page; its content takes the lead-in.
      leadIn={false}
      state={{
        value: state,
        onRetry: () => {
          void refetch();
        },
        empty: {
          icon: 'storefront-outline',
          title: t('usualStores.emptyTitle'),
          description: t('usualStores.emptyBody'),
          action: { label: t('usualStores.addStore'), onPress: addStore },
        },
      }}
      testID={catalogTestIDs.usualStoresScreen}
    >
      <StoreList
        data={stores ?? []}
        renderItem={({ item }) => {
          const pin: SwipeAction = {
            key: item.isPinned ? 'unpin' : 'pin',
            icon: item.isPinned ? 'pin' : 'pin-outline',
            label: item.isPinned
              ? t('usualStores.unpin')
              : t('usualStores.pin'),
            onPress: () => {
              void writes.setPinned(item.choice, !item.isPinned);
            },
          };
          return (
            <StoreRow
              option={item}
              readingSystem={readingSystem}
              status={{
                tone: item.compared ? 'neutral' : 'warning',
                text: statusOf(item, t),
              }}
              swipe={{
                testIDPrefix: catalogTestIDs.usualStoreRow(item.key),
                left: [pin],
                right: [
                  {
                    ...deleteAction(t('labels.remove'), () => {
                      remove(item);
                    }),
                    key: 'remove',
                  },
                ],
              }}
              trailing={
                // RNGH's, so the row's swipe does not also take the tap.
                <IconButton
                  name={pin.icon}
                  size="md"
                  tone={item.isPinned ? 'primary' : 'textSecondary'}
                  pulled
                  onPress={pin.onPress}
                  accessibilityLabel={pin.label}
                  accessibilityRole="button"
                  testID={catalogTestIDs.usualStorePin(item.key)}
                  selected={item.isPinned}
                />
              }
            />
          );
        }}
      />
    </SubScreen>
  );
};

export const UsualStoresScreen: React.FC<UsualStoresScreenProps> = props => {
  const { t } = useTranslation('catalog');
  const { goBack } = useAppNavigation();
  return (
    <HeldDataGate
      header={{ title: t('usualStores.title'), back: goBack }}
      testID={catalogTestIDs.usualStoresScreen}
    >
      <UsualStoresContent {...props} />
    </HeldDataGate>
  );
};
