import React from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { SwipeAwareScrollComponent } from '#components/atoms/SwipeAwareScrollComponent';
import type { ScreenProps, ScreenRefresh } from '#components/templates/Screen';
import { ThemedRefreshControl } from '#components/atoms/themedComponents';
import { StyleSheet } from 'react-native-unistyles';
import { MealTypeSection } from './MealTypeSection';
import { EmptyDayState } from './EmptyDayState';
import { useSwipeableCoordinator } from '#hooks/ui/useSwipeableCoordinator';
import type { MealTypeGroup } from '#features/mealPlan/hooks/useDailyMeals';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

interface MealScrollProps {
  children: React.ReactNode;
  testID: string;
  ref?: React.RefCallback<ScrollViewInstance>;
  /** As the page's own (`Screen`). */
  width?: ScreenProps['width'];
  /** Gives what it holds the page's height, for a state centred in it. */
  fills?: boolean;
  refresh?: ScreenRefresh;
}

/** The page the plan's meals scroll in, a day's or a week's. */
export const MealScroll: React.FC<MealScrollProps> = ({
  children,
  testID,
  ref,
  width,
  fills = false,
  refresh,
}) => {
  const scrollClearance = useScrollClearance();
  return (
    <SwipeAwareScrollComponent
      ref={ref}
      width={width}
      testID={testID}
      style={styles.container}
      contentContainerStyle={[
        styles.content(scrollClearance),
        fills && styles.contentEmpty,
      ]}
      showsVerticalScrollIndicator={false}
      refreshControl={
        refresh ? <ThemedRefreshControl {...refresh} /> : undefined
      }
    >
      {children}
    </SwipeAwareScrollComponent>
  );
};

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
  /** As the page's own (`Screen`). */
  width?: ScreenProps['width'];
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
  width,
  dayPicker,
  listHeader,
  refreshing = false,
  onRefresh,
}) => {
  // Ensure only one row's swipe-to-delete is open at a time across all sections.
  const { handleSwipeableWillOpen, handleSwipeableClose } =
    useSwipeableCoordinator();
  return (
    <MealScroll
      width={width}
      testID={mealPlanTestIDs.dayMealList}
      fills={isEmpty}
      refresh={onRefresh ? { refreshing, onRefresh } : undefined}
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
    </MealScroll>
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
