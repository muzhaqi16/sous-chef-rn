import { pantryTestIDs } from '#features/pantry/testIDs';
import { PantryItemCard } from '#features/pantry/components/PantryItemCard';
import { PantryActionsProvider } from '#features/pantry/components/PantryActionsContext';
import { PantryItemSkeleton } from '#features/pantry/components/skeletons/PantryItemSkeleton';
import React, { useRef, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { useTranslation } from '#i18n';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import type { StaticScreenProps } from '@react-navigation/native';
import { useFocusEffect } from '@react-navigation/native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { StyleSheet, useUnistyles } from 'react-native-unistyles';

import type { HeaderAction } from '#components/molecules/HeaderActionIcon';
import { DataStateView } from '#components/organisms/DataStateView';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import {
  SpotlightCoachMark,
  type TargetRect,
} from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { useFreezeStack } from '#features/pantry/hooks/useFreezeStack';
import { useStillGood } from '#features/pantry/hooks/useStillGood';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { usePantryManagement } from '#features/pantry/hooks/usePantryManagement';
import {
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

import { FLASHLIST_DEFAULTS } from '#constants/flashListDefaults';
import { useFlashListPerformance } from '#hooks/performance/useFlashListPerformance';
import { useDataReferenceTracker } from '#hooks/performance/useDataReferenceTracker';
import type { Translate } from '#i18n/types';
import type { PantryItem } from '#entities/pantryItem/domain/pantryItem';
import { EmptyState } from '#components/molecules/EmptyState';
import { SubScreen } from '#components/templates/SubScreen';
import { useScreenListInset } from '#components/templates/useScreenListInset';
import { useToday } from '#hooks/app/useToday';
import { HeldDataGate } from '#components/templates/HeldDataGate';

type FilteredPantryItemsParams = {
  mode?: FilteredPantryItemsMode;
};

// A shopping-list add sends the CATALOG item, `itemId`, never the stack's `id`.
type FilteredItem = PantryItem;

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
const getItemType = () => 'item';

/**
 * A screenful of the pantry row's skeleton. The count is arithmetic over the
 * theme, which the density and text-size preferences scale, so it reads `theme`
 * in JS.
 */
const FilteredSkeleton: React.FC = () => {
  const { theme } = useUnistyles();
  const { height: windowHeight } = useWindowDimensions();
  const count = Math.ceil(windowHeight / theme.sizes.itemCard.compact.height);

  return (
    <View testID={pantryTestIDs.loading}>
      {Array.from({ length: count }, (_, index) => (
        <PantryItemSkeleton key={index} />
      ))}
    </View>
  );
};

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
  if (state === 'loading') {
    return <FilteredSkeleton />;
  }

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

  const { toPantryItemDetail } = useAppNavigation();
  const listInset = useScreenListInset();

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
    actions: { refetch },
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

  // Full screen, so the per-cell wrapper's cost is worth the blank-cell
  // instrumentation (per-session sampled, 5% in release).
  const flashListRef = useRef<FlashListRef<FilteredItem>>(null);
  const perfCallbacks = useFlashListPerformance(flashListRef, {
    componentName: 'FilteredPantryItems',
    hasRealContent: filteredItems.length > 0,
    rowCount: filteredItems.length,
  });
  useDataReferenceTracker(
    filteredItems,
    'FilteredPantryItems.items',
    perfCallbacks.onDataReferenceChange,
  );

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

  const freezeStack = useFreezeStack();
  const askStillGood = useStillGood();
  const { canEditItems } = usePantryPermissions();

  const rowActions = {
    onItemPress: (id: string) => toPantryItemDetail({ itemId: id }),
    ...(canEditItems && {
      onItemFreeze: (id: string) => {
        void freezeStack(id);
      },
      onItemStillGood: askStillGood,
    }),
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
        <FlashList
          ref={flashListRef}
          CellRendererComponent={perfCallbacks.CellRendererComponent}
          onLoad={perfCallbacks.onLoad}
          onViewableItemsChanged={perfCallbacks.onViewableItemsChanged}
          onCommitLayoutEffect={perfCallbacks.onCommitLayoutEffect}
          renderScrollComponent={SwipeAwareScrollComponent}
          style={styles.scrollView}
          contentContainerStyle={[styles.scrollContent, listInset]}
          data={filteredItems}
          keyExtractor={keyExtractor}
          {...FLASHLIST_DEFAULTS.fullScreen}
          getItemType={getItemType}
          refreshControl={
            <ThemedRefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
            />
          }
          ListEmptyComponent={
            <FilteredEmpty
              state={dataState}
              onRetry={handleRefresh}
              icon={config.emptyIcon}
              message={config.emptyMessage}
            />
          }
          renderItem={({
            item,
            index,
          }: {
            item: FilteredItem;
            index: number;
          }) => (
            <PantryItemCard
              pantryItemId={item.id}
              onCartMeasure={index === 0 ? setItemCartRect : undefined}
            />
          )}
        />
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
    </SubScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  scrollView: {
    flex: 1,
  },
  scrollContent: {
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
