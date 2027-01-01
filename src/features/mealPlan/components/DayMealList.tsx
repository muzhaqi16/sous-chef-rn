import React from 'react';
import { View } from 'react-native';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { MealTypeSection } from './MealTypeSection';
import { EmptyDayState } from './EmptyDayState';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';
import type { MealTypeGroup } from '#features/mealPlan/hooks/useDailyMeals';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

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
  refreshing = false,
  onRefresh,
}) => {
  // Ensure only one row's swipe-to-delete is open at a time across all sections.
  const { handleSwipeableWillOpen, handleSwipeableClose } =
    useSwipeableCoordinator();
  const scrollClearance = useScrollClearance();
  return (
    <SwipeAwareScrollComponent
      testID={mealPlanTestIDs.dayMealList}
      style={styles.container}
      contentContainerStyle={[
        styles.content(scrollClearance),
        isEmpty && styles.contentEmpty,
      ]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        onRefresh ? (
          <ThemedRefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        ) : undefined
      }
    >
      {dayPicker ? <View style={styles.dayPicker}>{dayPicker}</View> : null}
      {!!listHeader && listHeader}
      {isEmpty ? (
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
              onToggleCompleted={onToggleCompleted}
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
