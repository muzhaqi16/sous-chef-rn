import { pantryTestIDs } from '#features/pantry/testIDs';
import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  type NativeSyntheticEvent,
  type NativeScrollEvent,
} from 'react-native';
import { useTranslation } from '#i18n';
import { useAnimatedReaction } from 'react-native-reanimated';
import { useFocusEffect } from '@react-navigation/native';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useLinkedId } from '#hooks/navigation/useLinkedId';
import { useOpenScanner } from '#hooks/navigation/useOpenScanner';
import { useTabBarAddMenu } from '#hooks/navigation/useTabBarAddMenu';
import type { TabBarAddAction } from '#context/TabBarActionsContext';
import { useCurrentHome } from '#features/pantry/hooks/useCurrentHome';
import { StyleSheet } from 'react-native-unistyles';
import { usePantrySelectorConfig } from '#features/pantry/screens/usePantrySelectorConfig';
import { useSelectorManagement } from '#hooks/ui/useSelectorManagement';
import {
  useTabBarSetters,
  useTabBarState,
} from '#context/TabBarActionsContext';
import { useCollapsibleScroll } from '#hooks/animations/useCollapsibleScroll';
import { SpotlightCoachMark } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import {
  useTutorialSequence,
  type TutorialStep,
} from '#hooks/ui/useTutorialSequence';
import { useTutorialSession } from '#hooks/ui/tutorialSession';
import {
  useActivationReached,
  useNoteActivationStep,
} from '#hooks/settings/useFeatureHint';
import { GUIDE_TOURS } from '#domain/guides';
import { Telemetry } from '#services/telemetry';
import { openFixCount, takePantryScrollToTop } from '#store/accessors';
import { useSetSelectedHomeId, useUnavailableReason } from '#store/useAppStore';
import { useFreezeStack } from '#features/pantry/hooks/useFreezeStack';
import { useStillGood } from '#features/pantry/hooks/useStillGood';
import { useLinkedPantry } from './useLinkedPantry';
import { usePantryScreen } from '#features/pantry/screens/usePantryScreen';
import { useTabScreenLifecycle } from '#hooks/performance/useTabScreenLifecycle';
import {
  PantryModalsProvider,
  usePantryModals,
} from '#features/pantry/context/PantryModalsContext';
import { AnimatedItemSelector } from '#components/organisms/AnimatedItemSelector/AnimatedItemSelector';
import { PantryContent } from '#features/pantry/components/PantryContent';
import type { PantryContentRef } from '#features/pantry/components/pantryDisplay/types';
import type { LocationFilter } from '#features/pantry/utils/pantryFilters';
import { PantryErrorBoundary } from '#components/providers/ScreenErrorBoundary';
import { DeferredScreen } from '#components/performance/DeferredScreen';
import { PantryScreenSkeleton } from '#features/pantry/components/skeletons/PantryScreenSkeleton';
import { SearchBar } from '#components/molecules/SearchBar';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { getDefaultPantryTabs } from '#features/pantry/components/pantryDisplay/constants';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import type { Translate } from '#i18n/types';
import { Screen } from '#components/templates/Screen';
import { HeldDataGate } from '#components/templates/HeldDataGate';
import { ListWithControls } from '#components/templates/ListWithControls';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { useHeldPantryCounts } from '#features/pantry/hooks/useHeldPantryCounts';
import { locationCountsOf } from '#features/pantry/hooks/usePantryManagement';
import { useToday } from '#hooks/app/useToday';
import { useSoonestDatedItem } from '#features/pantry/hooks/useSoonestDatedItem';
import { sortOptionLabelKey } from '#features/pantry/components/PantrySortModal';
import { IconButton } from '#components/atoms/IconButton';
import { usePantrySort } from '#features/pantry/hooks/usePantrySort';

// Switching pantries is taught once there are two to switch between.
function buildPantryTutorialSteps(
  t: Translate<'pantry'>,
  pantryCount: number,
): TutorialStep[] {
  return [
    {
      featureId: 'pantry_tutorial_settings',
      title: t('labels.pantrySettings'),
      subtitle: t('pantryScreen.tutorialPantrySettingsSubtitle'),
      rectKey: 'settingsIcon',
      when: () => pantryCount > 1,
    },
    {
      featureId: 'pantry_tutorial_add',
      title: t('pantryScreen.tutorialAddItemsTitle'),
      subtitle: t('pantryScreen.tutorialAddItemsSubtitle'),
      rectKey: 'addButton',
    },
  ];
}

/**
 * Runs every heavy hook; mounts only after DeferredScreen's deferred re-render,
 * so the skeleton paints instantly.
 */
const PantryMainInner: React.FC = () => {
  const {
    toHomeManagement,
    toPantryAnalytics,
    toPantrySettings,
    toPantryItem,
    toPantryItemDetail,
  } = useAppNavigation();
  const { setOverlayOpen, scrollTabBarHidden } = useTabBarSetters();

  // A link names a home (`pantry?homeId=`), a notification its pantry.
  useLinkedId('homeId', useSetSelectedHomeId());
  const dropLinkedPantry = useLinkedPantry();

  const {
    scrollBeginDragHandler,
    scrollHandler,
    scrollEndDragHandler,
    momentumEndHandler,
    isScrolledDown,
    isUserDragging,
  } = useCollapsibleScroll();

  // Scroll direction → tab bar visibility, UI thread only.
  useAnimatedReaction(
    () => isScrolledDown.get(),
    hidden => {
      scrollTabBarHidden.set(hidden);
    },
  );

  const screen = usePantryScreen();

  useTabScreenLifecycle({
    screenName: 'PantryMain',
    telemetryProperties: () => ({
      home_id: screen.selectedHomeId,
      pantry_id: screen.pantry?.id,
      item_count: screen.pantryItems.length,
      has_pantries: screen.pantries.length > 0,
    }),
  });

  const pantryContentRef = useRef<PantryContentRef>(null);

  const [isPantryFocused, setIsPantryFocused] = useState(true);
  const [onPantryFocus] = useState(() => () => {
    setIsPantryFocused(true);
    // A stale scroll-hidden state from a previous visit must not leave the bar
    // hidden.
    isScrolledDown.set(false);
    isUserDragging.set(false);
    scrollTabBarHidden.set(false);
    if (takePantryScrollToTop()) {
      pantryContentRef.current?.scrollToTop();
    }
    return () => {
      setIsPantryFocused(false);
      // Reset the scroll-driven hide so the bar reappears on other tabs.
      isUserDragging.set(false);
      scrollTabBarHidden.set(false);
    };
  });
  useFocusEffect(onPantryFocus);

  const {
    selectorVisible,
    handleOpenSelector,
    closeSelector,
    handleOverlayOpen,
    handleOverlayClose,
  } = useSelectorManagement({ setOverlayOpen });

  const pantryConfig = usePantrySelectorConfig({
    pantries: screen.pantries,
    selectedPantryId: screen.pantry?.id,
    loading: screen.loading,
    setSelectedPantryId: id => {
      dropLinkedPantry();
      screen.setSelectedPantryId(id);
    },
    closeSelector,
    toPantrySettings,
    toPantryAnalytics,
  });

  const canStartTutorial = !!screen.selectedHomeId;

  const handleItemPress = (id: string) => toPantryItemDetail({ itemId: id });
  const handleSelectHome = () => toHomeManagement();
  const handleCreatePantry = () => toPantrySettings();
  const stableNavigateTo = {
    pantryItem: (params: { itemId: string }) => toPantryItem(params),
  };

  return (
    <PantryModalsProvider
      pantryId={screen.pantry?.id}
      removeItem={screen.removeItem}
      navigateTo={stableNavigateTo}
      createLocation={screen.createLocation}
      creatingLocation={screen.creatingLocation}
      onScrollToTop={() => pantryContentRef.current?.scrollToTop()}
      searchQuery={screen.searchQuery}
      onSearchQueryClear={() => screen.setSearchQuery('')}
    >
      <PantryMainContent
        screen={screen}
        pantryContentRef={pantryContentRef}
        selectorVisible={selectorVisible}
        pantryConfig={pantryConfig}
        onItemPress={handleItemPress}
        onSettingsPress={handleOpenSelector}
        onSelectHome={handleSelectHome}
        onCreatePantry={handleCreatePantry}
        onOverlayOpen={handleOverlayOpen}
        onOverlayClose={handleOverlayClose}
        canStartTutorial={canStartTutorial}
        isPantryFocused={isPantryFocused}
        scrollBeginDragHandler={scrollBeginDragHandler}
        scrollHandler={scrollHandler}
        scrollEndDragHandler={scrollEndDragHandler}
        momentumEndHandler={momentumEndHandler}
      />
    </PantryModalsProvider>
  );
};

/**
 * Split from PantryMainInner so `usePantryModals()` resolves — it has to run
 * inside the provider.
 */
interface PantryMainContentProps {
  screen: ReturnType<typeof usePantryScreen>;
  pantryContentRef: React.RefObject<PantryContentRef | null>;
  selectorVisible: boolean;
  pantryConfig: ReturnType<typeof usePantrySelectorConfig>;
  onItemPress: (id: string) => void;
  onSettingsPress: () => void;
  onSelectHome: () => void;
  onCreatePantry: () => void;
  onOverlayOpen: () => void;
  onOverlayClose: () => void;
  canStartTutorial: boolean;
  isPantryFocused: boolean;
  scrollBeginDragHandler: () => void;
  scrollHandler: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  scrollEndDragHandler: (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => void;
  momentumEndHandler: () => void;
}

function PantryMainContent({
  screen,
  pantryContentRef,
  selectorVisible,
  pantryConfig,
  onItemPress,
  onSettingsPress,
  onSelectHome,
  onCreatePantry,
  onOverlayOpen,
  onOverlayClose,
  canStartTutorial,
  isPantryFocused,
  scrollBeginDragHandler,
  scrollHandler,
  scrollEndDragHandler,
  momentumEndHandler,
}: PantryMainContentProps) {
  const { t } = useTranslation('pantry');
  const { toReceiptScan } = useAppNavigation();
  const {
    handleConsumeItem,
    handleWasteItem,
    handleRestockItem,
    handleEditItem,
    handleDeleteItem,
    openAddSheet,
    openAddManually,
    setAddLocationSheetVisible,
  } = usePantryModals();

  const permissions = usePantryPermissions();
  const freezeStack = useFreezeStack();
  const askStillGood = useStillGood();
  const handleFreezeItem = (id: string) => {
    void freezeStack(id);
  };
  const { currentHome } = useCurrentHome();

  // Element positions for the tutorial spotlight coach-marks.
  const [settingsIconRect, setSettingsIconRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const { addButtonRect, isOverlayOpen } = useTabBarState();
  // "Stock your pantry", started from Today's Getting started card. While it
  // runs, the screen's own tour waits.
  const stockGuideStarted = useTutorialSession().startedGuides.has(
    GUIDE_TOURS.stock,
  );
  const unavailable = useUnavailableReason();
  const withoutAccount = unavailable === 'needsAccount';
  const openScanner = useOpenScanner(openAddManually);
  // Dated food is the other half of a new account's activation.
  const activationReached = useActivationReached();
  const noteActivationStep = useNoteActivationStep();
  const datedItemName = useSoonestDatedItem(screen.pantry?.id, {
    skip: !isPantryFocused || activationReached,
  });
  useEffect(() => {
    if (datedItemName) noteActivationStep('datedFood');
  }, [datedItemName, noteActivationStep]);

  const tutorial = useTutorialSequence({
    tourId: 'pantry_tutorial_settings',
    steps: buildPantryTutorialSteps(t, screen.pantries.length),
    targetRects: {
      settingsIcon: settingsIconRect,
      addButton: addButtonRect,
    },
    canStart: canStartTutorial,
    isPaused: !isPantryFocused || isOverlayOpen || stockGuideStarted,
  });

  const runTutorialTarget = (featureId: string) => {
    switch (featureId) {
      case 'pantry_tutorial_settings':
        onSettingsPress();
        break;
      case 'pantry_tutorial_add':
        Telemetry.trackEvent('add_pantry_item_clicked');
        openAddSheet();
        break;
      default:
        break;
    }
  };

  const canAdd =
    !screen.noHomeSelected &&
    !screen.noHomes &&
    !screen.noPantries &&
    permissions.canAddItems;

  // With nowhere to add yet, the `+` takes the step its empty state offers;
  // one action runs straight from the bar, with no menu.
  const nextStep: TabBarAddAction | null = screen.noHomes
    ? {
        key: 'getStarted',
        label: t('labels.getStarted'),
        icon: 'home-outline',
        onPress: onSelectHome,
      }
    : screen.noHomeSelected
    ? {
        key: 'chooseHome',
        label: t('pantryScreen.noHomeSelectedAction'),
        icon: 'home-outline',
        onPress: onSelectHome,
      }
    : screen.noPantries
    ? {
        key: 'createPantry',
        label: t('pantryScreen.noPantriesAction'),
        icon: 'basket-outline',
        onPress: onCreatePantry,
      }
    : null;
  // Otherwise every way to add is one tap from here, as on Recipes, and a
  // member who may not add is told so, and whom to ask.
  const addRefusal = permissions.canAddItems
    ? undefined
    : currentHome?.name
    ? t('moveToPantry.cannotAddBody', { home: currentHome.name })
    : t('errors.codes.forbidden');
  useTabBarAddMenu(
    nextStep
      ? [nextStep]
      : [
          {
            key: 'search',
            label: t('labels.searchToAdd'),
            icon: 'search',
            onPress: () => {
              Telemetry.trackEvent('add_pantry_item_clicked');
              openAddSheet();
            },
            disabledReason: addRefusal,
          },
          {
            key: 'barcode',
            label: t('labels.scanBarcode'),
            icon: 'barcode-outline',
            onPress: () =>
              openScanner({ source: 'pantry', pantryId: screen.pantry?.id }),
            disabledReason: addRefusal,
          },
          {
            key: 'receipt',
            label: t('labels.scanReceipt'),
            icon: 'receipt-outline',
            onPress: () => toReceiptScan(),
            disabledReason: addRefusal,
          },
          {
            key: 'manual',
            label: t('labels.addManually'),
            icon: 'create-outline',
            onPress: openAddManually,
            disabledReason: addRefusal,
          },
        ],
  );

  const handleAddLocationPress = () => {
    setAddLocationSheetVisible(true);
  };

  const coachStep = tutorial.currentStep;

  const stockGuide = useTutorialSequence({
    tourId: GUIDE_TOURS.stock,
    steps: [
      {
        featureId: 'stock_guide_receipt',
        title: withoutAccount
          ? t('pantryScreen.tutorialAddItemsTitle')
          : t('labels.scanReceipt'),
        // Reading a receipt is the server's.
        subtitle: withoutAccount
          ? t('pantryScreen.tutorialAddItemsSubtitle')
          : unavailable === 'offline'
          ? t('pantryScreen.stockGuideOffline')
          : t('pantryScreen.stockGuideSubtitle'),
        rectKey: 'addButton',
        when: () => canAdd,
      },
    ],
    targetRects: { addButton: addButtonRect },
    canStart: stockGuideStarted,
    isPaused: !isPantryFocused || isOverlayOpen,
  });
  const stockStep = stockGuide.currentStep;

  return (
    <Screen
      testID={pantryTestIDs.screen}
      scroll="list"
      gutter="none"
      header={{
        variant: 'tab',
        title: screen.pantry?.name ?? t('labels.pantry'),
        switchable: {
          onPress: onSettingsPress,
          accessibilityHint: t('labels.selectPantry'),
          testID: pantryTestIDs.selectPantryButton,
          onMeasure: setSettingsIconRect,
        },
      }}
    >
      <PantryContent
        ref={pantryContentRef}
        pantryId={screen.pantry?.id}
        items={screen.pantryItems}
        locationFilter={screen.locationFilter}
        onLocationFilterChange={screen.handleLocationFilterChange}
        locationCounts={screen.completeCounts}
        tabs={screen.combinedTabs}
        onAddLocation={handleAddLocationPress}
        searchQuery={screen.searchQuery}
        onSearchChange={screen.setSearchQuery}
        matchesElsewhere={screen.matchesElsewhere}
        sortOption={screen.pantrySortOption}
        sortDirection={screen.pantrySortDirection}
        onSortChange={screen.handleSortChange}
        onItemPress={onItemPress}
        onItemEdit={permissions.canEditItems ? handleEditItem : undefined}
        onItemDelete={permissions.canRemoveItems ? handleDeleteItem : undefined}
        onItemConsume={permissions.canEditItems ? handleConsumeItem : undefined}
        onItemWaste={permissions.canEditItems ? handleWasteItem : undefined}
        onItemRestock={permissions.canEditItems ? handleRestockItem : undefined}
        onItemFixCount={permissions.canEditItems ? openFixCount : undefined}
        onItemFreeze={permissions.canEditItems ? handleFreezeItem : undefined}
        onItemStillGood={permissions.canEditItems ? askStillGood : undefined}
        noHomeSelected={screen.noHomeSelected}
        noHomes={screen.noHomes}
        noPantries={screen.noPantries}
        pantriesHidden={screen.pantriesHidden}
        onSelectHome={onSelectHome}
        onCreatePantry={onCreatePantry}
        onAddItem={openAddSheet}
        addDisabledReason={addRefusal}
        onRefresh={screen.handleRefresh}
        refreshing={screen.isRefreshing}
        loading={screen.isLoadingInitial}
        itemsFailure={screen.itemsFailure}
        scrollHandler={scrollHandler}
        onScrollBeginDrag={scrollBeginDragHandler}
        onScrollEndDrag={scrollEndDragHandler}
        onMomentumScrollEnd={momentumEndHandler}
      />
      <AnimatedItemSelector
        isVisible={selectorVisible}
        config={pantryConfig}
        onOpen={onOverlayOpen}
        onClose={onOverlayClose}
      />
      {/* Tutorial spotlight coach-marks */}
      {stockStep ? (
        <SpotlightCoachMark
          targetRect={stockStep.targetRect}
          title={stockStep.title}
          subtitle={stockStep.subtitle}
          onDismiss={stockGuide.skipAll}
          onClose={stockGuide.pause}
          onTargetPress={() => {
            if (!unavailable) toReceiptScan();
            stockGuide.advance();
          }}
        />
      ) : coachStep ? (
        <SpotlightCoachMark
          targetRect={coachStep.targetRect}
          title={coachStep.title}
          subtitle={coachStep.subtitle}
          stepIndex={coachStep.stepIndex}
          totalSteps={coachStep.totalSteps}
          waitsForAction={coachStep.waitsForAction}
          demo={coachStep.demo}
          onDismiss={tutorial.skipAll}
          onClose={tutorial.pause}
          onNext={tutorial.advanceInPlace}
          onTargetPress={() => {
            runTutorialTarget(coachStep.featureId);
            tutorial.advance();
          }}
        />
      ) : null}
    </Screen>
  );
}

const noop = () => {};

const PantryMainFallback: React.FC = () => {
  const { t } = useTranslation('pantry');
  const { pantry } = useCurrentPantry();
  const { option: pantrySortOption } = usePantrySort();
  const { counts } = useHeldPantryCounts(pantry?.id ?? null, useToday());
  const locationCounts = counts && locationCountsOf(counts);
  return (
    // The loaded screen's header, controls and list inset, with the same
    // title, so nothing moves when it mounts.
    <Screen
      scroll="list"
      gutter="none"
      header={{
        variant: 'tab',
        title: pantry?.name ?? t('labels.pantry'),
        switchable: { onPress: noop },
      }}
    >
      <ListWithControls
        controls={
          <>
            {/* PantryContent's accessory and trailing button: each is a whole
                touch target that sets its row's height. */}
            <SearchBar
              value=""
              onChangeText={noop}
              placeholder={t('pantryScreen.searchPlaceholder')}
              editable={false}
              accessory={{
                icon: 'sort',
                onPress: noop,
                accessibilityLabel: t('pantryScreen.sortedBy', {
                  field: t(sortOptionLabelKey(pantrySortOption)),
                }),
              }}
            />
            <ChipScrollRow<LocationFilter>
              // A number widens its chip, so it is here from the first frame.
              options={getDefaultPantryTabs(t, {
                outOfStock: !!locationCounts && locationCounts.outOfStock > 0,
              }).map(tab => ({
                ...tab,
                ...(locationCounts ? { count: locationCounts[tab.key] } : {}),
              }))}
              selected="all"
              onSelect={noop}
              edgeFadeColor="background"
              trailing={
                <IconButton
                  name="add"
                  tone="primary"
                  pulled="end"
                  onPress={noop}
                  accessibilityLabel={t('labels.addLocation')}
                />
              }
            />
          </>
        }
      >
        <View style={styles.rows}>
          <PantryScreenSkeleton />
        </View>
      </ListWithControls>
    </Screen>
  );
};

// The screen-level boundary keeps a mutation failure from resetting the whole app.
export const PantryMain: React.FC<{
  /**
   * The ask to turn notifications on: a later feature's, filled in by
   * navigation. Before the content, so it takes the session's one unprompted
   * slot ahead of the tab's tour.
   */
  ExpiryPushAsk: React.ComponentType;
}> = ({ ExpiryPushAsk }) => {
  const { t } = useTranslation('pantry');
  return (
    <PantryErrorBoundary>
      <HeldDataGate
        header={{ variant: 'tab', title: t('labels.pantry') }}
        testID={pantryTestIDs.screen}
      >
        <ExpiryPushAsk />
        <DeferredScreen
          fallback={<PantryMainFallback />}
          component={PantryMainInner}
        />
      </HeldDataGate>
    </PantryErrorBoundary>
  );
};
// Under `gutter="none"` the skeleton rows take the gutter `PantryContent`'s
// rows take.
const styles = StyleSheet.create(theme => ({
  rows: {
    paddingHorizontal: theme.layout.pageGutter,
  },
}));
