import React, { useState } from 'react';
import type { IconName } from '#components/atoms/Icon';
import { IconButton } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAnimatedReaction } from 'react-native-reanimated';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTabBarAddMenu } from '#hooks/navigation/useTabBarAddMenu';
import { useTabBarSetters } from '#context/TabBarActionsContext';
import { CaptureRows } from '#features/recipes/components/capture/CaptureRows';
import { RecipeCaptureHost } from '#features/recipes/components/capture/RecipeCaptureHost';
import { useRecipeCaptureMenu } from '#features/recipes/components/capture/useRecipeCaptureMenu';
import { useCollapsibleScroll } from '#hooks/animations/useCollapsibleScroll';
import { StyleSheet } from 'react-native-unistyles';
import { ItemList } from '#components/organisms/ItemList';
import { NeedsAccountState } from '#components/organisms/NeedsAccountState';
import {
  SearchBar,
  type SearchBarAction,
} from '#components/molecules/SearchBar';
import { ModeTabs } from '#components/molecules/ModeTabs';
import { useTabScreenLifecycle } from '#hooks/performance/useTabScreenLifecycle';
import { useCommitTracking } from '#hooks/performance/useCommitTracking';
import { DeferredScreen } from '#components/performance/DeferredScreen';
import { RecipeSkeleton } from '#features/recipes/components/skeletons/RecipeSkeleton';
import { ListWithControls } from '#components/templates/ListWithControls';
import { ItemCardSkeleton } from '#components/molecules/ItemCardSkeleton';
import { PaginationFooter } from '#components/atoms/PaginationFooter';
import { SpotlightCoachMark } from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { InlineTourHint } from '#components/molecules/InlineTourHint';
import { useTutorialSequence } from '#hooks/ui/useTutorialSequence';
import { useFeatureFlag } from '#hooks/settings/useFeatureFlag';
import { useTutorialSession } from '#hooks/ui/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import {
  useHasOwnRecipe,
  useSavedRecipeIds,
} from '#entities/recipe/recipeData';
import { useUnavailableReason, useUserId } from '#store/useAppStore';
import { useTranslation, type TranslationKey } from '#i18n';
import { IngredientSelectorSheet } from '#features/recipes/components/recipeSearch/IngredientSelectorSheet';
import {
  useRecipeScreen,
  type RecipeEmptyReason,
} from '#features/recipes/hooks/useRecipeScreen';
import { useSuggestionCounts } from '#features/recipes/hooks/useSuggestionCounts';
import { RecipeFilterSheet } from '#features/recipes/components/RecipeFilterSheet';
import { ActiveFilterChipsRow } from '#features/recipes/components/ActiveFilterChipsRow';
import { Text } from '#components/atoms/Text';
import { useDiscoveryPantry } from '#features/recipes/hooks/useCatalogDiscovery';
import { Screen } from '#components/templates/Screen';
import { recipesTestIDs } from '#features/recipes/testIDs';
import type { BarAction } from '#components/molecules/BarActions';
import { getRecipeTutorialSteps } from '#features/recipes/components/recipeTutorialSteps';
import { RecipeSearchInput } from '#features/recipes/components/RecipeSearchInput';
import { recipeRowText } from '#features/recipes/ui/RecipeRowText';

type RecipeSearchMode = 'name' | 'ingredients';
const SEARCH_MODES: readonly RecipeSearchMode[] = ['name', 'ingredients'];
const SEARCH_MODE_LABEL: Record<RecipeSearchMode, TranslationKey<'recipes'>> = {
  name: 'recipes.searchByName',
  ingredients: 'recipes.searchByIngredients',
};

const EMPTY_ICON: Record<RecipeEmptyReason, IconName> = {
  offline: 'cloud-offline-outline',
  unfinished: 'alert-circle-outline',
  noMatch: 'search-outline',
  idle: 'restaurant-outline',
};

// ── Inner component (thin — delegates to useRecipeScreen facade) ──

const RecipeMainInner: React.FC = () => {
  const { t } = useTranslation('recipes');
  useCommitTracking('RecipeMain');
  const { toRecipeCreate, toRecipeDetail, toSavedRecipes, toMyRecipes } =
    useAppNavigation();

  // Single facade hook for all data + state
  const screen = useRecipeScreen();

  // A new key empties the name field, which keeps its keystrokes to itself.
  const [searchFieldKey, setSearchFieldKey] = useState(0);

  // ── Scroll direction tracking (tab bar hide on scroll down) ──
  const { scrollTabBarHidden } = useTabBarSetters();
  const {
    scrollBeginDragHandler,
    scrollHandler,
    scrollEndDragHandler,
    momentumEndHandler,
    isScrolledDown,
    isUserDragging,
  } = useCollapsibleScroll();

  useAnimatedReaction(
    () => isScrolledDown.get(),
    hidden => {
      scrollTabBarHidden.set(hidden);
    },
  );

  const [isRecipeFocused, setIsRecipeFocused] = useState(true);
  const [onRecipeFocus] = useState(() => () => {
    setIsRecipeFocused(true);
    // Return to a clean, visible tab bar on focus so a stale scroll-hidden
    // state from a previous visit can never leave the bar hidden.
    isScrolledDown.set(false);
    isUserDragging.set(false);
    scrollTabBarHidden.set(false);
    return () => {
      setIsRecipeFocused(false);
      // Reset scroll-driven tab bar hide so tab bar reappears on other tabs
      isUserDragging.set(false);
      scrollTabBarHidden.set(false);
    };
  });
  useFocusEffect(onRecipeFocus);

  type LayoutRect = { x: number; y: number; width: number; height: number };
  type TutorialTarget =
    | 'savedButton'
    | 'myRecipesButton'
    | 'pantryButton'
    | 'firstRecipe';

  // Single state for all layout rects — avoids 4 separate re-renders
  const [buttonRects, setButtonRects] = useState<
    Partial<Record<TutorialTarget, LayoutRect>>
  >({});
  const setButtonRect = (key: TutorialTarget, rect: LayoutRect) => {
    setButtonRects(prev => {
      // Skip if already measured — button positions don't change after initial layout
      if (prev[key]) return prev;
      return { ...prev, [key]: rect };
    });
  };

  const [isSheetOpen, setIsSheetOpen] = useState(false);

  // Each sheet takes `visible`; `useStandardBottomSheet` presents and dismisses
  // off it, releasing the backdrop on blur. No manual present or dismiss: those
  // hit gorhom 5.2.14's dismiss-before-present wedge.
  const [ingredientSheetVisible, setIngredientSheetVisible] = useState(false);
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);

  // "Cook from your pantry", started from Today's Getting started card. While
  // it runs, the screen's own tour waits.
  const cookGuideStarted = useTutorialSession().startedGuides.has(
    GUIDE_TOURS.cook,
  );
  const unavailable = useUnavailableReason();
  const withoutAccount = unavailable === 'needsAccount';
  // The server matches a pantry's food to recipes.
  const canSearchByPantry = screen.hasPantryItems && !withoutAccount;
  const cookGuide = useTutorialSequence({
    tourId: GUIDE_TOURS.cook,
    steps: [
      {
        featureId: 'cook_guide_suggestions',
        title: t('labels.basedOnPantry'),
        // Pantry suggestions are the server's to rank, expiring food first.
        subtitle: withoutAccount
          ? t('recipes.cookGuideNeedsAccount')
          : unavailable === 'offline'
          ? t('recipes.cookGuideOffline')
          : t('recipes.cookGuideSuggestions'),
        rectKey: 'firstRecipe',
      },
      // The tab's own pantry tip: seeing either counts for both.
      {
        featureId: 'recipe_tutorial_pantry',
        title: t('recipes.cookWithPantry'),
        subtitle: t('recipes.cookWithPantrySubtitle'),
        rectKey: 'pantryButton',
        when: () => canSearchByPantry,
      },
      // A recipe is cooked from the meal plan: the guide waits for that cook,
      // of whichever recipe the user opened and planned.
      {
        featureId: 'cook_guide_cook',
        title: t('recipes.cookGuideCook', { tab: t('labels.mealPlan') }),
        subtitle: '',
        rectKey: 'firstRecipe',
        presentation: 'inline',
        advanceOn: { event: 'recipe.cooked' },
      },
    ],
    targetRects: {
      firstRecipe: buttonRects.firstRecipe ?? null,
      pantryButton: buttonRects.pantryButton ?? null,
    },
    canStart: cookGuideStarted,
    isPaused: !isRecipeFocused || isSheetOpen,
  });

  const hasSaved = useSavedRecipeIds().size > 0;
  const hasOwnRecipe = useHasOwnRecipe(useUserId());
  const tutorial = useTutorialSequence({
    tourId: 'recipe_tutorial_saved',
    steps: getRecipeTutorialSteps(t, {
      hasSaved: () => hasSaved,
      hasOwnRecipe: () => hasOwnRecipe,
      hasPantryItems: () => canSearchByPantry,
    }),
    targetRects: {
      savedButton: buttonRects.savedButton ?? null,
      myRecipesButton: buttonRects.myRecipesButton ?? null,
      pantryButton: buttonRects.pantryButton ?? null,
    },
    canStart: true,
    isPaused: !isRecipeFocused || isSheetOpen || cookGuideStarted,
  });

  useTabScreenLifecycle({
    screenName: 'RecipeMain',
    telemetryProperties: () => ({
      discovery_count: screen.discovery.rows.length,
    }),
  });

  // Capture is a seam: off, its entries, sheets and rows are not rendered and
  // the `+` writes a recipe at once, as it always has.
  const capture = useRecipeCaptureMenu();

  // The ways to add a recipe, nearest the `+` first; one entry runs at once.
  useTabBarAddMenu([
    ...capture.entries,
    {
      key: 'manual',
      label: t('recipes.writeItMyself'),
      icon: 'create-outline',
      onPress: () => toRecipeCreate(),
      testID: recipesTestIDs.addManually,
    },
  ]);

  const openIngredientSelector = () => {
    setIngredientSheetVisible(true);
  };

  const openFilterSheet = () => {
    setFilterSheetVisible(true);
  };

  // Track sheet open/close — filters are saved on close but search is NOT
  // auto-triggered; the user presses the search button to apply new filters.
  // Also keep our visibility state in sync when the user dismisses via swipe.
  const handleSheetChange = (index: number) => {
    setIsSheetOpen(index >= 0);
    if (index < 0) {
      setFilterSheetVisible(false);
    }
  };

  const countSuggestionOpened = useSuggestionCounts(
    { surface: 'recipes', filtered: screen.activeFilterCount > 0 },
    screen.showsSuggestions,
  );
  const handleItemPress = (id: string | number) => {
    const row = screen.items.find(item => item.id === String(id));
    if (!row) return;
    if (screen.showsSuggestions) countSuggestionOpened(row.target);
    toRecipeDetail(row.target);
  };

  // Two ways to search: by name, or by what the pantry holds. The API cannot
  // combine them, so they are modes; the filters narrow either.
  const filtersIngredients = useFeatureFlag('ingredientSearchFilters');
  const [chosenSearchMode, setSearchMode] = useState<RecipeSearchMode>('name');
  const searchMode: RecipeSearchMode = canSearchByPantry
    ? chosenSearchMode
    : 'name';
  // A search belongs to the mode that ran it, so switching modes drops it and
  // the list returns to suggestions. The picked ingredients stay picked.
  const switchSearchMode = (mode: RecipeSearchMode) => {
    if (mode === searchMode) return;
    screen.clearSearch();
    setSearchMode(mode);
  };

  // The badge is a child of the labelled button, so the label carries its count.
  const filterAccessory: SearchBarAction = {
    icon: 'options-outline',
    onPress: openFilterSheet,
    accessibilityLabel:
      screen.activeFilterCount > 0
        ? t('a11y.counterValue', {
            label: t('recipes.dietaryRestrictions'),
            value: t('recipes.filtersActiveSummary', {
              count: screen.activeFilterCount,
            }),
          })
        : t('recipes.dietaryRestrictions'),
    badge: screen.activeFilterCount,
  };

  const emptyState = screen.emptyStateConfig && {
    icon: EMPTY_ICON[screen.emptyStateConfig.reason],
    title: screen.emptyStateConfig.title,
    description: screen.emptyStateConfig.description,
    action: screen.emptyStateConfig.action,
  };

  const ingredientNames = [...screen.selectedIngredients].join(', ');

  const headerActions: BarAction[] = [
    {
      icon: 'bookmark-outline',
      onPress: toSavedRecipes,
      accessibilityLabel: t('recipes.savedRecipes'),
      onMeasure: rect => setButtonRect('savedButton', rect),
    },
    {
      icon: 'reader-outline',
      onPress: toMyRecipes,
      accessibilityLabel: t('recipes.myRecipes'),
      onMeasure: rect => setButtonRect('myRecipesButton', rect),
    },
  ];

  const SearchResultsHeader = (() => {
    if (!screen.showSearchResults) return null;
    return (
      <View style={styles.searchResultsHeader}>
        <Text role="label" tone="secondary">
          {t(
            screen.searchResults.length === 1
              ? 'recipes.resultSingular'
              : 'recipes.resultPlural',
            { count: screen.searchResults.length },
          )}
        </Text>
        <IconButton
          name="close"
          size="sm"
          tone="textSecondary"
          pulled
          onPress={() => {
            screen.clearSearch();
            setSearchFieldKey(key => key + 1);
          }}
          accessibilityLabel={t('recipes.clearSearch')}
          accessibilityRole="button"
        />
      </View>
    );
  })();

  const recipeListHeader = (
    <>
      {capture.enabled ? <CaptureRows /> : null}
      {/* The active-filter row shows over a search that took them; the
          filter button's badge is always on. */}
      {screen.searchFiltered ? (
        <ActiveFilterChipsRow
          filters={screen.activeFilters}
          onRemoveFilter={screen.removeFilter}
          onClearAll={screen.clearFiltersAndSearchAgain}
        />
      ) : null}
      {SearchResultsHeader}
      {cookGuide.inlineStep ? (
        <InlineTourHint
          text={cookGuide.inlineStep.title}
          stepIndex={cookGuide.inlineStep.stepIndex}
          totalSteps={cookGuide.inlineStep.totalSteps}
          onClose={cookGuide.pause}
          onEnd={cookGuide.skipAll}
        />
      ) : null}
    </>
  );

  return (
    <Screen
      testID={recipesTestIDs.recipesScreen}
      header={{
        variant: 'tab',
        title: t('labels.recipes'),
        actions: headerActions,
      }}
      scroll="list"
      gutter="none"
    >
      <ListWithControls
        controls={
          <>
            {canSearchByPantry ? (
              <ModeTabs<RecipeSearchMode>
                options={SEARCH_MODES}
                value={searchMode}
                onChange={switchSearchMode}
                formatLabel={mode => t(SEARCH_MODE_LABEL[mode])}
                tabTestID={recipesTestIDs.searchModeTab}
                onTabLayout={(mode, rect) => {
                  if (mode === 'ingredients')
                    setButtonRect('pantryButton', rect);
                }}
              />
            ) : null}
            {searchMode === 'name' ? (
              <RecipeSearchInput
                key={searchFieldKey}
                onSearch={screen.handleTextSearch}
                initialQuery={screen.searchQuery}
                onClear={screen.clearSearch}
                accessory={filterAccessory}
              />
            ) : (
              // The same field, read-only: it shows the picked ingredients and
              // opens the pantry picker, whose Search button runs the search.
              <SearchBar
                value={ingredientNames}
                onChangeText={noop}
                placeholder={t('recipes.cookWithPantry')}
                onPress={openIngredientSelector}
                accessibilityLabel={
                  ingredientNames || t('recipes.cookWithPantry')
                }
                testID={recipesTestIDs.ingredientPicker}
                accessory={filtersIngredients ? filterAccessory : undefined}
              />
            )}
          </>
        }
      >
        {/* A search in flight always shows the skeleton so the tap gets instant
          feedback (and any stale prior results are replaced); discovery's
          initial load only skeletons when there's nothing on screen yet. */}
        {screen.searchLoading ||
        (screen.discovery.loading &&
          !screen.showSearchResults &&
          screen.items.length === 0) ? (
          <RecipeSkeleton header={recipeListHeader} />
        ) : (
          <ItemList
            items={screen.items.map(item => ({
              ...item,
              ...recipeRowText(item),
            }))}
            cover={<RecipeSkeleton header={recipeListHeader} />}
            onItemPress={handleItemPress}
            refreshing={screen.refreshing}
            onRefresh={screen.handleRefresh}
            emptyState={
              emptyState ?? (
                <NeedsAccountState
                  description={t('errors.searchNeedsAccount')}
                  {...(!screen.searchPerformed && {
                    title: t('recipes.moreWithAccount'),
                    lead: {
                      label: t('recipes.myRecipes'),
                      onPress: toMyRecipes,
                    },
                  })}
                />
              )
            }
            dataMode={screen.showSearchResults ? 'search' : 'discovery'}
            onScroll={scrollHandler}
            onScrollBeginDrag={scrollBeginDragHandler}
            onScrollEndDrag={scrollEndDragHandler}
            onMomentumScrollEnd={momentumEndHandler}
            scrollEventThrottle={16}
            ListHeaderComponent={
              <View style={styles.listHeader}>
                {recipeListHeader}
                {/* The gap down to the first row, taken only under a block. */}
                <View />
              </View>
            }
            onFirstRowMeasure={
              cookGuideStarted
                ? rect => setButtonRect('firstRecipe', rect)
                : undefined
            }
            onEndReached={
              screen.searchHasMore
                ? screen.loadMoreSearch
                : screen.discoveryHasMore
                ? screen.loadMoreDiscovery
                : undefined
            }
            ListFooterComponent={
              <PaginationFooter
                hasMore={screen.searchHasMore || screen.discoveryHasMore}
                isFetchingMore={screen.searchLoadingMore}
                itemCount={screen.items.length}
                SkeletonComponent={ItemCardSkeleton}
                skeletonCount={2}
                networkWithheld={unavailable !== null}
              />
            }
          />
        )}
      </ListWithControls>

      <IngredientSelectorSheet
        visible={ingredientSheetVisible}
        screen={screen}
        onSheetChange={open => {
          setIsSheetOpen(open);
          if (!open) {
            setIngredientSheetVisible(false);
          }
        }}
      />

      {capture.enabled ? <RecipeCaptureHost {...capture.host} /> : null}

      {/* Filter Bottom Sheet — lazy-mounted for performance */}
      <RecipeFilterSheet
        visible={filterSheetVisible}
        onRequestClose={() => setFilterSheetVisible(false)}
        activeFilters={screen.activeFilters}
        onApplyFilters={screen.applyFilters}
        onSheetChange={handleSheetChange}
        // The pantry's suggestions take the meal type alone.
        showsSuggestions={
          !screen.showSearchResults && screen.discovery.mode === 'pantry'
        }
      />

      {cookGuide.currentStep ? (
        <SpotlightCoachMark
          targetRect={cookGuide.currentStep.targetRect}
          title={cookGuide.currentStep.title}
          subtitle={cookGuide.currentStep.subtitle}
          stepIndex={cookGuide.currentStep.stepIndex}
          totalSteps={cookGuide.currentStep.totalSteps}
          onDismiss={cookGuide.skipAll}
          onClose={cookGuide.pause}
          onNext={cookGuide.advanceInPlace}
          onTargetPress={() => {
            if (cookGuide.currentStep?.featureId === 'recipe_tutorial_pantry') {
              switchSearchMode('ingredients');
              openIngredientSelector();
            }
            cookGuide.advance();
          }}
        />
      ) : tutorial.currentStep ? (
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
          onTargetPress={() => {
            const featureId: string = tutorial.currentStep?.featureId ?? '';
            switch (featureId) {
              case 'recipe_tutorial_saved':
                toSavedRecipes();
                break;
              case 'recipe_tutorial_my_recipes':
                toMyRecipes();
                break;
              case 'recipe_tutorial_pantry':
                switchSearchMode('ingredients');
                openIngredientSelector();
                break;
              default:
                break;
            }
            tutorial.advance();
          }}
        />
      ) : null}
    </Screen>
  );
};

const noop = () => {};

// The loaded screen's chrome, read from the same pantry, so nothing moves when
// it mounts; discovery is assumed to answer, as it does online.
const RecipeMainFallback: React.FC = () => {
  const { t } = useTranslation('recipes');
  const { pantryItems } = useDiscoveryPantry();
  return (
    <Screen
      header={{
        variant: 'tab',
        title: t('labels.recipes'),
        actions: [
          {
            icon: 'bookmark-outline',
            onPress: noop,
            accessibilityLabel: t('recipes.savedRecipes'),
          },
          {
            icon: 'reader-outline',
            onPress: noop,
            accessibilityLabel: t('recipes.myRecipes'),
          },
        ],
      }}
      scroll="list"
      gutter="none"
    >
      <ListWithControls
        controls={
          <>
            {pantryItems.length > 0 ? (
              <ModeTabs<RecipeSearchMode>
                options={SEARCH_MODES}
                value="name"
                onChange={noop}
                formatLabel={mode => t(SEARCH_MODE_LABEL[mode])}
              />
            ) : null}
            <SearchBar
              value=""
              onChangeText={noop}
              placeholder={t('recipes.searchPlaceholder')}
              editable={false}
              accessory={{
                icon: 'options-outline',
                onPress: noop,
                accessibilityLabel: t('recipes.dietaryRestrictions'),
              }}
            />
          </>
        }
      >
        <RecipeSkeleton />
      </ListWithControls>
    </Screen>
  );
};

export const RecipeMain: React.FC = () => (
  <DeferredScreen
    fallback={<RecipeMainFallback />}
    component={RecipeMainInner}
  />
);

const styles = StyleSheet.create(theme => ({
  // The row rhythm between the list's header blocks and down to the first row;
  // the controls above hold the gap to it.
  listHeader: {
    gap: theme.layout.rowGap,
  },
  searchResultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
  },
}));
