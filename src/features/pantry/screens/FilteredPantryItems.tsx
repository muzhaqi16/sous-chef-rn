import { pantryTestIDs } from '#features/pantry/testIDs';
import { PantryItemCard } from '#features/pantry/components/PantryItemCard';
import { PantryActionsProvider } from '#features/pantry/components/PantryActionsContext';
import { PantryListSkeletonOverlay } from '#features/pantry/components/PantryListSkeletonOverlay';
import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import type { StaticScreenProps } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';

import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { DataStateView } from '#components/organisms/DataStateView';
import { SwipeRowList } from '#components/organisms/SwipeRowList';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import {
  SpotlightCoachMark,
  type TargetRect,
} from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { PantryJobSheets } from '#features/pantry/components/modals/PantryJobSheets';
import { usePantryItemActions } from '#features/pantry/hooks/usePantryItemActions';
import { usePantryManagement } from '#features/pantry/hooks/usePantryManagement';
import { usePantryRowActions } from '#features/pantry/hooks/usePantryRowActions';
import {
  EDIT_PAGE,
  listedStacks,
  serverFiltersOf,
  type FilteredPantryItemsMode,
} from '#features/pantry/domain/filteredPantryItems';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { ShoppingListPickerSheet } from '#features/shoppingList/ui/ShoppingListPickerSheet';
import { useStockCart } from '#features/pantry/hooks/useStockCart';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import {
  useTutorialSequence,
  type TutorialStep,
} from '#hooks/ui/useTutorialSequence';

import type { Translate } from '#i18n/types';
import { EmptyState } from '#components/molecules/EmptyState';
import { SubScreen } from '#components/templates/SubScreen';
import { useToday } from '#hooks/app/useToday';
import { HeldDataGate } from '#components/templates/HeldDataGate';

type FilteredPantryItemsParams = {
  mode?: FilteredPantryItemsMode;
};

interface ModeConfig {
  title: string;
  emptyMessage: string;
  emptyIcon: string;
  tutorialSteps: TutorialStep[];
}

function buildModeConfig(
  t: Translate<'pantry'>,
): Record<FilteredPantryItemsMode, ModeConfig> {
  return {
    lowStock: {
      title: t('filteredPantry.lowStockTitle'),
      emptyMessage: t('filteredPantry.lowStockEmpty'),
      emptyIcon: 'cube-outline',
      tutorialSteps: [
        {
          featureId: 'low_stock_tutorial_item_cart',
          title: t('labels.addToShoppingList'),
          subtitle: t('filteredPantry.tutorialAddSubtitle'),
          rectKey: 'itemCart',
        },
        {
          featureId: 'low_stock_tutorial_header_cart',
          title: t('filteredPantry.tutorialAddAllTitle'),
          subtitle: t('filteredPantry.tutorialAddAllSubtitle'),
          rectKey: 'headerCart',
        },
      ],
    },
    expiring: {
      title: t('filteredPantry.expiringTitle'),
      emptyMessage: t('filteredPantry.expiringEmpty'),
      emptyIcon: 'time-outline',
      tutorialSteps: [],
    },
    expired: {
      title: t('filteredPantry.expiredTitle'),
      emptyMessage: t('filteredPantry.expiredEmpty'),
      emptyIcon: 'alert-circle-outline',
      tutorialSteps: [],
    },
  };
}

const keyExtractor = (item: { id: string }) => item.id;

interface FilteredEmptyProps {
  state: DataState;
  onRetry: () => void;
  icon: string;
  message: string;
}

/**
 * Error and offline get their own branch because the empty message is
 * congratulatory ("You're all stocked up") — good news the app has no evidence
 * for if the fetch failed; skeletons cannot stand in for a failure either.
 */
const FilteredEmpty: React.FC<FilteredEmptyProps> = ({
  state,
  onRetry,
  icon,
  message,
}) => {
  // The skeleton behind the list shows instead.
  if (state === 'loading') return null;

  if (state === 'error' || state === 'offline') {
    return <DataStateView state={state} onRetry={onRetry} />;
  }

  return <EmptyState icon={icon} title={message} iconColor={undefined} />;
};

const FilteredPantryItemsContent: React.FC<
  StaticScreenProps<FilteredPantryItemsParams | undefined>
> = ({ route }) => {
  const { t } = useTranslation('pantry');
  const mode = route.params?.mode ?? 'lowStock';
  const today = useToday();
  const config = buildModeConfig(t)[mode];

  const { toPantryItem, toPantryItemDetail } = useAppNavigation();

  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [onScreenFocus] = useState(() => () => {
    setIsScreenFocused(true);
    return () => setIsScreenFocused(false);
  });
  useFocusEffect(onScreenFocus);

  // Use cache-only hook for pantry resolution (no network requests)
  const { pantry } = useCurrentPantry();

  const {
    state: { items: allItems, loading, hasResult, skipped },
    actions: { refetch, removeItem },
  } = usePantryManagement(pantry?.id, {
    filters: serverFiltersOf(mode, today),
  });

  // Classified on the FETCHED set: a client filter narrowing to nothing is the
  // genuine empty case, a fetch that never returned is not.
  const dataState = useDataState({
    loading,
    hasResult,
    skipped,
    isEmpty: allItems.length === 0,
  });

  const filteredItems = listedStacks(allItems, mode, today);
  // The rows on screen: the header's cart adds what the person is looking at,
  // not a set the server picks and the client cannot see.
  const cart = useStockCart({ rows: () => filteredItems });

  const [itemCartRect, setItemCartRect] = useState<TargetRect | null>(null);
  const [headerCartRect, setHeaderCartRect] = useState<TargetRect | null>(null);

  const tutorial = useTutorialSequence({
    // The low-stock list's, the one with steps.
    tourId: 'low_stock_tutorial_item_cart',
    steps: config.tutorialSteps,
    targetRects: {
      itemCart: itemCartRect,
      headerCart: headerCartRect,
    },
    canStart: filteredItems.length > 0 && !loading,
    isPaused: !isScreenFocused,
  });

  const { refreshing, onRefresh: handleRefresh } = usePullToRefresh(refetch);

  const { jobs, handleEditItem, handleDeleteItem } = usePantryItemActions({
    pantryId: pantry?.id,
    removeItem,
    navigateTo: {
      pantryItem: ({ itemId }) =>
        toPantryItem({ itemId, page: EDIT_PAGE[mode] }),
    },
  });
  const rowActions = {
    onItemPress: (id: string) => toPantryItemDetail({ itemId: id }),
    ...usePantryRowActions({ ...jobs, handleEditItem, handleDeleteItem }),
    ...(cart.isOffered && { onItemAddToList: cart.add }),
  };

  const headerRightActions: HeaderAction[] | undefined = cart.isOffered
    ? [
        {
          icon: 'cart-outline',
          accessibilityLabel: t('labels.addToShoppingList'),
          onPress: cart.addAll,
          loading: cart.busy,
          testID: pantryTestIDs.addAllLowStockButton,
          onMeasure: setHeaderCartRect,
        },
      ]
    : undefined;

  return (
    <SubScreen
      title={config.title}
      actions={headerRightActions}
      scroll="list"
      gutter="none"
      // The list starts the page; its content takes the lead-in.
      leadIn={false}
    >
      <PantryActionsProvider actions={rowActions}>
        <View style={styles.list}>
          {/* An earlier sibling, so the rows draw over it as they show. */}
          {dataState === 'loading' ? (
            <PantryListSkeletonOverlay style={styles.skeleton} />
          ) : null}
          <SwipeRowList
            name="FilteredPantryItems"
            rows={filteredItems}
            keyOf={keyExtractor}
            belowControls={false}
            renderRow={({ id }, { onRemove }) => (
              <PantryItemCard
                pantryItemId={id}
                onCartMeasure={
                  id === filteredItems[0]?.id ? setItemCartRect : undefined
                }
                onRemove={onRemove}
              />
            )}
            refreshing={refreshing}
            onRefresh={handleRefresh}
            empty={
              <FilteredEmpty
                state={dataState}
                onRetry={handleRefresh}
                icon={config.emptyIcon}
                message={config.emptyMessage}
              />
            }
          />
        </View>
      </PantryActionsProvider>

      {tutorial.currentStep ? (
        <SpotlightCoachMark
          targetRect={tutorial.currentStep.targetRect}
          title={tutorial.currentStep.title}
          subtitle={tutorial.currentStep.subtitle}
          stepIndex={tutorial.currentStep.stepIndex}
          totalSteps={tutorial.currentStep.totalSteps}
          waitsForAction={tutorial.currentStep.waitsForAction}
          demo={tutorial.currentStep.demo}
          onDismiss={tutorial.skipAll}
          onClose={tutorial.pause}
          onNext={tutorial.advanceInPlace}
          onTargetPress={tutorial.advance}
        />
      ) : null}

      <ShoppingListPickerSheet
        {...cart.sheet}
        defaultNewListName={config.title}
      />
      <PantryJobSheets jobs={jobs} />
    </SubScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  list: {
    flex: 1,
  },
  // Its rows sit where the list's content puts the real ones.
  skeleton: {
    paddingTop: theme.layout.pageTop,
    paddingHorizontal: theme.layout.pageGutter,
  },
}));

export const FilteredPantryItems: typeof FilteredPantryItemsContent = props => {
  const { t } = useTranslation('pantry');
  const { goBack } = useAppNavigation();
  const { title } = buildModeConfig(t)[props.route.params?.mode ?? 'lowStock'];
  return (
    <HeldDataGate header={{ title, back: goBack }}>
      <FilteredPantryItemsContent {...props} />
    </HeldDataGate>
  );
};
