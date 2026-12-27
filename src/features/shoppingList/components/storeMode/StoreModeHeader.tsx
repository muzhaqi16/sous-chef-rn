import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Text } from '#components/atoms/Text';
import { ProgressBar } from '#components/atoms/ProgressBar';
import { kitTestIDs } from '#components/testIDs';
import {
  ChipScrollRow,
  type ChipOption,
} from '#components/molecules/ChipScrollRow';
import { DetailLine } from '#features/shoppingList/components/DetailLine';
import { StorePickLine } from '#features/shoppingList/components/StorePickLine';
import { useTranslation } from '#i18n';
import type { AisleHeaderRow } from '#features/shoppingList/components/SortableShoppingList/types';
import type { AisleRouteNote } from '#features/shoppingList/screens/useLearnedRouteNote';
import type {
  StoreModeEstimate,
  StoreModeTab,
} from '#features/shoppingList/screens/useStoreMode';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';

interface StoreModeHeaderProps {
  cartCount: number;
  totalCount: number;
  estimate: StoreModeEstimate | null;
  storeName: string | null;
  /** The list's household, whose usual stores the picker lists first. */
  homeId: string | null;
  canChooseStore: boolean;
  onChooseStore: (store: { id: string; name: string }) => void;
  routeNote: AisleRouteNote | null;
  aisles: AisleHeaderRow[];
  lineCount: number;
  tab: StoreModeTab;
  onTabChange: (tab: StoreModeTab) => void;
}

/**
 * How far the trip is, where it is, and the pantry's location row over the
 * list's aisles, with the cart last: the controls of Store mode's
 * `ListWithControls`, which insets and stacks them.
 */
export const StoreModeHeader: React.FC<StoreModeHeaderProps> = ({
  cartCount,
  totalCount,
  estimate,
  storeName,
  homeId,
  canChooseStore,
  onChooseStore,
  routeNote,
  aisles,
  lineCount,
  tab,
  onTabChange,
}) => {
  const { t } = useTranslation('shoppingList');
  const storeLine = storeName
    ? t('shoppingListScreens.storeMode.atStore', { store: storeName })
    : t('shoppingListScreens.storeMode.chooseStore');

  const testIDOf = (key: StoreModeTab) =>
    kitTestIDs.filterTab(shoppingListTestIDs.aisleTabPrefix, key);
  const options: ChipOption<StoreModeTab>[] = [
    {
      key: 'all',
      label: t('shoppingListScreens.aisles.all'),
      count: lineCount,
      testID: testIDOf('all'),
    },
    ...aisles.map(aisle => ({
      key: aisle.department,
      label: t(`shoppingListScreens.aisles.department.${aisle.department}`),
      count: aisle.count,
      testID: testIDOf(aisle.department),
    })),
    {
      key: 'cart',
      label: t('shoppingListScreens.storeMode.cart'),
      icon: 'cart-outline',
      count: cartCount,
      testID: testIDOf('cart'),
    },
  ];

  // Off, the trip reads as what is left to buy, with no cost.
  const showPrices = useBudgetAndPricesEnabled();
  const toGo =
    showPrices &&
    estimate &&
    (estimate.priced === estimate.lines
      ? t('shoppingListScreens.storeMode.estimate', { price: estimate.price })
      : t('shoppingListScreens.storeMode.estimatePartial', {
          price: estimate.price,
          priced: estimate.priced,
          count: estimate.lines,
        }));
  const pricedAt =
    estimate?.pricedAt &&
    t('shoppingListScreens.storeMode.pricesOf', { store: estimate.pricedAt });
  const estimateText = toGo && pricedAt ? `${toGo} · ${pricedAt}` : toGo;

  // An empty block would still take the stack's gap.
  const hasDetails =
    canChooseStore || !!storeName || !!estimateText || !!routeNote;

  return (
    <>
      <View style={styles.progress}>
        <Text role="label">
          {t('shoppingListScreens.storeMode.inCart', {
            done: cartCount,
            count: totalCount,
          })}
        </Text>
        <ProgressBar value={totalCount > 0 ? cartCount / totalCount : 0} />
      </View>
      {hasDetails ? (
        <View style={styles.details}>
          {canChooseStore ? (
            <StorePickLine
              storeName={storeName}
              homeId={homeId}
              onPick={onChooseStore}
              testID={shoppingListTestIDs.storeModeChooseStore}
              fieldTestID={shoppingListTestIDs.storeModeStoreField}
            >
              {storeLine}
            </StorePickLine>
          ) : storeName ? (
            <DetailLine icon="storefront-outline">{storeLine}</DetailLine>
          ) : null}
          {estimateText ? (
            <DetailLine icon="pricetag-outline">{estimateText}</DetailLine>
          ) : null}
          {routeNote ? (
            <DetailLine
              icon="walk-outline"
              testID={shoppingListTestIDs.aisleRouteNote}
            >
              {t(
                routeNote.ownTrips
                  ? 'shoppingListScreens.aisles.yourRoute'
                  : 'shoppingListScreens.aisles.shoppersRoute',
                { store: routeNote.storeName },
              )}
            </DetailLine>
          ) : null}
        </View>
      ) : null}
      <ChipScrollRow<StoreModeTab>
        options={options}
        selected={tab}
        onSelect={onTabChange}
        edgeFadeColor="background"
      />
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  progress: {
    gap: theme.spacing.sm,
  },
  details: {
    gap: theme.spacing.xsPlus,
  },
}));
