import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Screen } from '#components/templates/Screen';
import type { BarAction } from '#components/molecules/BarActions';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import { SectionHeaderRow } from '#components/molecules/SectionHeaderRow';
import { RowGroup } from '#components/atoms/RowGroup';
import {
  StatCard,
  StatCardSkeleton,
} from '#features/today/components/StatCard';
import { GettingStartedCard } from '#features/today/components/GettingStartedCard';
import {
  useGettingStarted,
  type GettingStartedItem,
} from '#features/today/hooks/useGettingStarted';
import { ItemCard } from '#components/organisms/ItemCard';
import { DataStateView } from '#components/organisms/DataStateView';
import { ItemCardSkeleton } from '#components/molecules/ItemCardSkeleton';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import {
  SpotlightCoachMark,
  type TargetRect,
} from '#components/organisms/SpotlightCoachMark/SpotlightCoachMark';
import { kitTestIDs } from '#components/testIDs';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTabBarAddMenu } from '#hooks/navigation/useTabBarAddMenu';
import { useTutorialSequence } from '#hooks/ui/useTutorialSequence';
import { tutorialSession } from '#hooks/app/tutorialSession';
import { GUIDE_TOURS } from '#domain/guides';
import { useIsScreenFocused } from '#hooks/utils/useIsScreenFocused';
import {
  useSetPendingTabAdd,
  useShoppingListState,
  useUser,
  useUsesWithoutAccount,
} from '#store/useAppStore';
import { recipeRowText } from '#features/recipes/ui/RecipeRowText';
import { PantryCheck } from '#features/pantry/ui/PantryCheck';
import { MealPlanItemCard } from '#features/mealPlan/ui/MealPlanItemCard';
import { MealPlanItemCardSkeleton } from '#features/mealPlan/ui/MealPlanItemCardSkeleton';
import { PlannedMealCook } from '#features/mealPlan/ui/PlannedMealCook';
import { useSuggestionCounts } from '#features/recipes/hooks/useSuggestionCounts';
import { todayTestIDs } from '#features/today/testIDs';
import { useMarkFullyDrawn } from './useMarkFullyDrawn';
import { useReportTodayReady } from '#features/today/hooks/useReportTodayReady';
import {
  SUGGESTION_PREVIEW,
  useTodayOverview,
} from '#features/today/hooks/useTodayOverview';

/** The app's first tab: the household's overview and its app-wide controls. */
export const TodayMain: React.FC = () => {
  const { t } = useTranslation('today');
  const {
    toHomeManagement,
    toNotifications,
    toProfile,
    toFilteredPantryItems,
    toRecipeDetail,
    toPantryMain,
    toShoppingListMain,
    toRecipeMain,
    toMealPlanMain,
  } = useAppNavigation();
  const overview = useTodayOverview();
  const withoutAccount = useUsesWithoutAccount();
  // A first run is content too: a new account's launch would otherwise never mark.
  useMarkFullyDrawn(overview.state === 'ready' || overview.state === 'empty');
  useReportTodayReady(overview.dataHeld);
  const setPendingTabAdd = useSetPendingTabAdd();
  const { setSelectedShoppingListId } = useShoppingListState();
  const user = useUser();

  const [householdRect, setHouseholdRect] = useState<TargetRect | null>(null);
  const isFocused = useIsScreenFocused();
  // Switching homes is taught only to someone with two, under Pantry's old
  // id; a one-home account is shown nothing here.
  const tutorial = useTutorialSequence({
    tourId: 'pantry_tutorial_home',
    steps: [
      {
        featureId: 'pantry_tutorial_home',
        title: t('today.tutorialHouseholdTitle'),
        subtitle: t('today.tutorialHouseholdSubtitle'),
        rectKey: 'household',
        when: () => overview.homeCount !== null && overview.homeCount > 1,
      },
    ],
    targetRects: { household: householdRect },
    canStart: overview.state === 'ready' && overview.homeCount !== null,
    isPaused: !isFocused,
  });

  // The owning tab runs its own add once it has focus (`useTabBarAddMenu`).
  const addPantryItem = () => {
    setPendingTabAdd({ tab: 'Pantry', actionKey: 'search' });
    toPantryMain();
  };
  useTabBarAddMenu([
    {
      key: 'pantry',
      label: t('labels.addPantryItem'),
      icon: 'home-outline',
      onPress: addPantryItem,
    },
    {
      key: 'list',
      label: t('labels.addToShoppingList'),
      icon: 'list-outline',
      onPress: () => {
        setPendingTabAdd({ tab: 'ShoppingList', actionKey: 'search' });
        toShoppingListMain();
      },
    },
    {
      key: 'meal',
      label: t('labels.addMeal'),
      icon: 'calendar-outline',
      onPress: () => {
        setPendingTabAdd({ tab: 'MealPlan', actionKey: 'meal' });
        toMealPlanMain();
      },
    },
    {
      key: 'recipe',
      label: t('labels.addRecipe'),
      icon: 'book-outline',
      onPress: () => {
        setPendingTabAdd({ tab: 'Recipe' });
        toRecipeMain();
      },
    },
  ]);

  const openHousehold = () => toHomeManagement();
  const openTodaysPlan = () => toMealPlanMain(overview.planToShow);

  const notifications: BarAction = {
    icon: 'notifications-outline',
    onPress: toNotifications,
    // The badge is drawn only, so the label carries its count.
    accessibilityLabel:
      overview.unreadCount > 0
        ? t('a11y.counterValue', {
            label: t('labels.notifications'),
            value: t('today.unreadCount', { count: overview.unreadCount }),
          })
        : t('labels.notifications'),
    badge: overview.unreadCount,
    testID: todayTestIDs.notificationsButton,
  };
  const actions: BarAction[] = [
    // Nobody can notify a person with no account.
    ...(withoutAccount ? [] : [notifications]),
    {
      icon: 'person-circle-outline',
      person: { photoUri: user?.profilePicture },
      // An avatar reads at a larger size than the glyphs beside it.
      size: 'lg',
      onPress: toProfile,
      accessibilityLabel: t('a11y.openProfile'),
      testID: kitTestIDs.tab('Profile'),
    },
  ];

  const firstRun: EmptyStateProps = overview.needsHousehold
    ? {
        icon: 'home-outline',
        title: t('pantryScreen.noHomeTitle'),
        description: t('pantryScreen.noHomeDescription'),
        action: { label: t('labels.getStarted'), onPress: openHousehold },
        testID: todayTestIDs.firstRun,
      }
    : {
        icon: 'basket-outline',
        title: t('today.firstRunTitle'),
        description: t('today.firstRunDescription'),
        action: {
          label: t('labels.addPantryItem'),
          icon: 'add',
          onPress: addPantryItem,
        },
        testID: todayTestIDs.firstRun,
      };

  const { counts, meals, moreMeals, mealsState, suggestions, shopping } =
    overview;
  const countSuggestionOpened = useSuggestionCounts(
    { surface: 'today', filtered: false },
    !suggestions.loading && suggestions.items.length > 0,
  );
  const gettingStarted = useGettingStarted({
    pantryItemCount: counts?.total ?? null,
  });
  // Each item's guide runs on the tab it opens, even with tips off.
  const startItem = (item: GettingStartedItem) => {
    tutorialSession.startGuide(GUIDE_TOURS[item]);
    switch (item) {
      case 'stock':
        toPantryMain();
        break;
      case 'shop':
        toShoppingListMain();
        break;
      case 'cook':
        toRecipeMain();
        break;
      case 'plan':
        toMealPlanMain();
        break;
    }
  };

  return (
    <Screen
      header={{
        variant: 'tab',
        title: overview.householdName ?? t('today.householdFallback'),
        actions,
        switchable: {
          onPress: openHousehold,
          accessibilityHint: t('today.householdHint'),
          testID: todayTestIDs.householdTitle,
          onMeasure: setHouseholdRect,
        },
      }}
      scroll="scroll"
      scrollTestID={todayTestIDs.scroll}
      refresh={{
        refreshing: overview.refreshing,
        onRefresh: overview.refresh,
      }}
      state={{
        // The page draws itself while only the counts are still to come.
        value: overview.countsLoading ? 'ready' : overview.state,
        onRetry: overview.retry,
        empty: firstRun,
      }}
      testID={todayTestIDs.screen}
    >
      {/* While it shows, the card takes the tiles' place. */}
      {gettingStarted.card ? (
        <GettingStartedCard
          {...gettingStarted.card}
          onStart={startItem}
          onHide={gettingStarted.hide}
        />
      ) : counts ? (
        <View style={styles.stats}>
          <StatCard
            count={counts.expired}
            label={t('filteredPantry.expiredTitle')}
            tone="error"
            onPress={() => toFilteredPantryItems({ mode: 'expired' })}
            accessibilityLabel={t('pantryScreen.expiredCount', {
              count: counts.expired,
            })}
            testID={todayTestIDs.statCard('expired')}
          />
          <StatCard
            count={counts.expiring}
            label={t('filteredPantry.expiringTitle')}
            tone="warning"
            onPress={() => toFilteredPantryItems({ mode: 'expiring' })}
            accessibilityLabel={t('pantryScreen.expiringCount', {
              count: counts.expiring,
            })}
            testID={todayTestIDs.statCard('expiring')}
          />
          <StatCard
            count={counts.lowStock}
            label={t('filteredPantry.lowStockTitle')}
            tone="info"
            onPress={() => toFilteredPantryItems({ mode: 'lowStock' })}
            accessibilityLabel={t('pantryScreen.lowStockCount', {
              count: counts.lowStock,
            })}
            testID={todayTestIDs.statCard('lowStock')}
          />
        </View>
      ) : overview.countsLoading ? (
        <View style={styles.stats}>
          {[
            t('filteredPantry.expiredTitle'),
            t('filteredPantry.expiringTitle'),
            t('filteredPantry.lowStockTitle'),
          ].map(label => (
            <StatCardSkeleton
              key={label}
              label={label}
              testID={todayTestIDs.statCardSkeleton}
            />
          ))}
        </View>
      ) : null}

      <View>
        <PantryCheck isFocused={isFocused} />
        <SectionHeaderRow
          title={t('today.mealsTitle')}
          action={
            meals.length > 0
              ? {
                  label: t('today.seePlan'),
                  onPress: openTodaysPlan,
                  testID: todayTestIDs.mealsSeePlan,
                }
              : undefined
          }
        />
        {meals.length === 0 &&
        (mealsState === 'offline' || mealsState === 'error') ? (
          <DataStateView state={mealsState} onRetry={overview.retryMeals} />
        ) : (
          <RowGroup>
            {meals.length > 0 ? (
              meals.map(
                ({ id, item, mealTypeLabel, planName, recipeId, onToggle }) => (
                  <View key={id} testID={todayTestIDs.mealRow(id)}>
                    <MealPlanItemCard
                      item={item}
                      mealTypeLabel={mealTypeLabel}
                      planName={planName}
                      onToggleCompleted={onToggle}
                      onPress={
                        recipeId
                          ? () => toRecipeDetail({ recipeId })
                          : undefined
                      }
                    />
                  </View>
                ),
              )
            ) : mealsState === 'loading' ? (
              <MealPlanItemCardSkeleton />
            ) : moreMeals ? (
              <ItemCard
                id="nothing-left"
                title={t('today.nothingLeft')}
                subtitle={t('today.openMealPlan')}
                onPress={openTodaysPlan}
                testID={todayTestIDs.nothingLeft}
              />
            ) : (
              <ItemCard
                id="nothing-planned"
                title={t('today.nothingPlanned')}
                subtitle={t('today.planMeal')}
                onPress={openTodaysPlan}
                testID={todayTestIDs.nothingPlanned}
              />
            )}
          </RowGroup>
        )}
      </View>

      {suggestions.loading || suggestions.items.length > 0 ? (
        <View>
          <SectionHeaderRow
            title={
              suggestions.fromPantry
                ? t('labels.basedOnPantry')
                : t('labels.recipesToTry')
            }
            action={{
              label: t('labels.seeAll'),
              onPress: toRecipeMain,
              testID: todayTestIDs.suggestionsSeeAll,
            }}
          />
          <RowGroup>
            {suggestions.loading
              ? Array.from({ length: SUGGESTION_PREVIEW }, (_, index) => (
                  <ItemCardSkeleton key={index} />
                ))
              : suggestions.items.map(suggestion => (
                  <ItemCard
                    key={suggestion.id}
                    id={suggestion.id}
                    title={suggestion.title}
                    {...recipeRowText(suggestion)}
                    leftElement={<RowThumbnail uri={suggestion.imageUrl} />}
                    onPress={() => {
                      countSuggestionOpened(suggestion.target);
                      toRecipeDetail(suggestion.target);
                    }}
                  />
                ))}
          </RowGroup>
        </View>
      ) : null}

      {shopping ? (
        <View>
          <SectionHeaderRow title={t('labels.shoppingList')} />
          <RowGroup>
            <ItemCard
              id={shopping.id}
              title={shopping.name}
              subtitle={t('today.itemsLeft', { count: shopping.itemsLeft })}
              onPress={() => {
                setSelectedShoppingListId(shopping.id);
                toShoppingListMain();
              }}
              testID={todayTestIDs.shoppingRow}
            />
          </RowGroup>
        </View>
      ) : null}
      <PlannedMealCook {...overview.cook} />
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
          onTargetPress={() => {
            tutorial.advance();
            openHousehold();
          }}
        />
      ) : null}
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.sm,
  },
}));
