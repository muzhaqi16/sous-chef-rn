import React from 'react';
import { View } from 'react-native';
import Animated, {
  FadeInRight,
  LayoutAnimationConfig,
} from 'react-native-reanimated';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { MealTypeSection } from './MealTypeSection';
import { EmptyDayState } from './EmptyDayState';
import { dayPaneStyles } from './dayPaneStyles';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';
import type { MealTypeGroup } from '#features/mealPlan/hooks/useDailyMeals';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import type { ServingNutrition } from '#entities/mealPlan/domain/planFigures';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { motion } from '#theme/motion';

interface DayMealListProps {
  selectedDate: Date;
  dailyMeals: MealTypeGroup[];
  isEmpty: boolean;
  /** Whether cooking the meal took stock from the pantry, as the server last said. */
  pantryUpdated?: (mealId: string) => boolean;
  onToggleCompleted?: (
    id: string,
    isCompleted: boolean,
    hasRecipe: boolean,
  ) => void;
  onItemPress?: (id: string) => void;
  onDeleteItem?: (id: string) => void;
  onAddMeal?: (mealType?: MealType) => void;
  /** The calendar, where it scrolls with the meals. */
  dayPicker?: React.ReactNode;
  listHeader?: React.ReactNode;
  /** A meal with none keeps a place to add it, so every day has one shape. */
  keepsPlaces?: boolean;
  /**
   * Stands beside the meals, on a page of the window's width; null keeps its
   * place for what is still on its way.
   */
  sidePane?: React.ReactNode;
  /** One serving of a meal, for its row to state; absent where the row has no room. */
  servingNutrition?: (mealId: string) => ServingNutrition | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}

export const DayMealList: React.FC<DayMealListProps> = ({
  selectedDate,
  dailyMeals,
  isEmpty,
  pantryUpdated,
  onToggleCompleted,
  onItemPress,
  onDeleteItem,
  onAddMeal,
  dayPicker,
  listHeader,
  keepsPlaces = false,
  sidePane,
  servingNutrition,
  refreshing = false,
  onRefresh,
}) => {
  // Ensure only one row's swipe-to-delete is open at a time across all sections.
  const { handleSwipeableWillOpen, handleSwipeableClose } =
    useSwipeableCoordinator();
  const scrollClearance = useScrollClearance();
  const hasSidePane = sidePane !== undefined;
  const showsEmptyState = isEmpty && !keepsPlaces;
  const meals = (
    <>
      {listHeader}
      {showsEmptyState ? (
        <EmptyDayState selectedDate={selectedDate} canAdd={!!onAddMeal} />
      ) : (
        <>
          {/* Meal sections grouped by type */}
          {dailyMeals.map(group => (
            <MealTypeSection
              key={group.mealType}
              mealType={group.mealType}
              label={group.label}
              items={group.items}
              pantryUpdated={pantryUpdated}
              holdsPlace={keepsPlaces}
              onToggleCompleted={onToggleCompleted}
              servingNutrition={servingNutrition}
              onItemPress={onItemPress}
              onDeleteItem={onDeleteItem}
              onAddMeal={
                onAddMeal ? () => onAddMeal(group.mealType) : undefined
              }
              onSwipeableWillOpen={handleSwipeableWillOpen}
              onSwipeableClose={handleSwipeableClose}
            />
          ))}
        </>
      )}
    </>
  );
  return (
    <SwipeAwareScrollComponent
      width={hasSidePane ? 'window' : 'page'}
      testID={mealPlanTestIDs.dayMealList}
      style={styles.container}
      contentContainerStyle={[
        styles.content(scrollClearance),
        showsEmptyState && styles.contentEmpty,
      ]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <ThemedRefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        ) : undefined
      }
    >
      {dayPicker ? <View style={styles.dayPicker}>{dayPicker}</View> : null}
      {/* One tree with the pane open or folded, so the rows stay mounted. */}
      {keepsPlaces ? (
        <View style={hasSidePane ? dayPaneStyles.panes : null}>
          <View
            style={[
              dayPaneStyles.meals,
              hasSidePane && dayPaneStyles.mealsBesidePane,
            ]}
          >
            {meals}
          </View>
          {/* A pane open from the start stands there at once. */}
          <LayoutAnimationConfig skipEntering>
            {hasSidePane ? (
              <Animated.View
                entering={FadeInRight.duration(motion.timing.STANDARD)}
                style={dayPaneStyles.sidePane}
              >
                {sidePane}
              </Animated.View>
            ) : null}
          </LayoutAnimationConfig>
        </View>
      ) : (
        meals
      )}
    </SwipeAwareScrollComponent>
  );
};

DayMealList.displayName = 'DayMealList';

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
  },
  // The list owns the gutter for everything it renders, rows included, and
  // spaces its blocks: the header's notes and each meal's section.
  content: (scrollClearance: number) => ({
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: scrollClearance,
    gap: theme.layout.stackGap,
  }),
  // The calendar brings its own gutter, so it steps out of the list's.
  dayPicker: {
    marginHorizontal: -theme.layout.pageGutter,
  },
  contentEmpty: {
    flexGrow: 1,
  },
}));
