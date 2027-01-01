import React from 'react';
import { View, ScrollView } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { SkeletonBase } from '#components/atoms/Skeleton/SkeletonBase';
import { MealPlanItemCardSkeleton } from '#features/mealPlan/ui/MealPlanItemCardSkeleton';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import { Icon } from '#components/atoms/Icon';
import { RowGroup } from '#components/atoms/RowGroup';
import { isSameDay } from 'date-fns';
import type { PlannedMeal } from '#entities/mealPlan/domain/mealPlan';
import { daysWithMealsOf } from '#features/mealPlan/domain/dayMeals';
import { WeekDays } from '#features/mealPlan/components/WeekDays';
import { toDateKey } from '#domain/dateKey';
import { commonStyles } from '#styles/commonStyles';

interface MealPlanSkeletonProps {
  /** Whether the screen opens on the whole week, as on a tablet, or on one day. */
  showsWeek: boolean;
  weekDays: readonly Date[];
  selectedDate: Date;
  /** The plan's meals: a day with one has the strip's dot, and a row for each. */
  meals: readonly PlannedMeal[];
}

/** Mirrors MealPlanMain's fixed calendar over its scrolling meals. */
export const MealPlanSkeleton: React.FC<MealPlanSkeletonProps> = ({
  showsWeek,
  weekDays,
  selectedDate,
  meals,
}) => {
  const scrollClearance = useScrollClearance();
  const daysWithMeals = daysWithMealsOf(meals);
  const column = showsWeek ? null : commonStyles.pageColumn;
  return (
    <View style={styles.container}>
      <View style={[column, styles.weekStrip]}>
        <View style={styles.arrowButton}>
          <Icon name="chevron-back" size="sm" tone="border" />
        </View>

        <View style={styles.daysRow}>
          {weekDays.map(day => {
            const selected = isSameDay(day, selectedDate);
            const dateKey = toDateKey(day);
            return (
              <View key={dateKey} style={styles.daySlot}>
                <View
                  style={[styles.dayItem, selected && styles.dayItemSelected]}
                >
                  <View style={styles.dayLabelLine}>
                    <SkeletonBase
                      width={20}
                      height={12}
                      borderRadius={3}
                      style={selected ? styles.selectedBone : undefined}
                    />
                  </View>
                  <View style={styles.dayNumberLine}>
                    <SkeletonBase
                      width={16}
                      height={16}
                      borderRadius={3}
                      style={selected ? styles.selectedBone : undefined}
                    />
                  </View>
                  {/* The strip is as tall as its tallest day: a dot adds to it. */}
                  {daysWithMeals.has(dateKey) ? (
                    <View
                      style={[
                        styles.mealDot,
                        selected && styles.mealDotSelected,
                      ]}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}
        </View>

        <View style={styles.arrowButton}>
          <Icon name="chevron-forward" size="sm" tone="border" />
        </View>
      </View>

      <View style={[column, styles.toggleBar]}>
        <View style={styles.toggleLine} />
        <Icon name="chevron-down" size="xs" tone="border" />
        <View style={styles.toggleLine} />
      </View>

      {showsWeek ? (
        <WeekDays
          days={weekDays.map(toDateKey)}
          opensOn={toDateKey(selectedDate)}
          header={<NutritionBones />}
          renderDay={day => (
            <DayBones
              rows={meals.filter(meal => meal.plannedOn === day).length}
            />
          )}
        />
      ) : (
        <ScrollView
          style={styles.list}
          contentContainerStyle={[
            commonStyles.pageColumn,
            styles.listContent(scrollClearance),
          ]}
          showsVerticalScrollIndicator={false}
        >
          <NutritionBones />

          {Array.from({ length: 4 }, (_, sectionIndex) => (
            <View key={sectionIndex} style={styles.section}>
              <HeadingBones width={60} />
              <MealPlanItemCardSkeleton />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
};

const NutritionBones: React.FC = () => (
  <View style={styles.nutritionHeader}>
    <View style={styles.headingLine}>
      <SkeletonBase width={140} height={16} borderRadius={4} />
    </View>
    <View style={styles.nutritionHeaderRight}>
      <SkeletonBase width={80} height={14} borderRadius={4} />
      <Icon name="chevron-down" size="sm" tone="border" />
    </View>
  </View>
);

/** A heading beside its add control. */
const HeadingBones: React.FC<{ width: number }> = ({ width }) => (
  <View style={styles.sectionHeader}>
    <View style={styles.headingLine}>
      <SkeletonBase width={width} height={16} borderRadius={4} />
    </View>
    <SkeletonBase width={20} height={20} borderRadius={10} />
  </View>
);

/** A day of the week: its heading over its meals, or the line an empty day has. */
const DayBones: React.FC<{ rows: number }> = ({ rows }) => (
  <>
    <HeadingBones width={110} />
    {rows > 0 ? (
      <RowGroup>
        {Array.from({ length: rows }, (_, row) => (
          <MealPlanItemCardSkeleton key={row} />
        ))}
      </RowGroup>
    ) : (
      <View style={styles.captionLine}>
        <SkeletonBase width={120} height={12} borderRadius={4} />
      </View>
    )}
  </>
);

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: (scrollClearance: number) => ({
    // Match DayMealList's gutter and stack; the fixed calendar above brings
    // its own.
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: scrollClearance,
    gap: theme.layout.stackGap,
  }),
  weekStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
  },
  // `WeekStrip`'s arrow: an `IconButton`'s touch target.
  arrowButton: {
    minWidth: theme.sizes.touchTarget.min,
    minHeight: theme.sizes.touchTarget.min,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.xs,
  },
  daysRow: {
    flex: 1,
    flexDirection: 'row',
  },
  daySlot: {
    flexGrow: 1,
    alignItems: 'center',
  },
  dayItem: {
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.sm,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    minWidth: 40,
  },
  dayItemSelected: {
    backgroundColor: theme.colors.primary,
  },
  dayLabelLine: {
    minHeight: theme.type.label.lineHeight,
    justifyContent: 'center',
    marginBottom: theme.spacing['2xs'],
  },
  dayNumberLine: {
    minHeight: theme.type.bodyStrong.lineHeight,
    justifyContent: 'center',
  },
  selectedBone: {
    backgroundColor: theme.colors.onPrimary,
    opacity: 0.5,
  },
  mealDot: {
    width: 5,
    height: 5,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.border,
    marginTop: theme.spacing['2xsPlus'],
  },
  mealDotSelected: {
    backgroundColor: theme.colors.surface,
  },
  // `CalendarToggleBar`: a touch target's height.
  toggleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.sizes.touchTarget.min,
    gap: theme.spacing.sm,
  },
  toggleLine: {
    flex: 1,
    height: theme.borderWidth.hairline,
    backgroundColor: theme.colors.border,
    maxWidth: 80,
  },
  nutritionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
  },
  nutritionHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
  },
  headingLine: {
    minHeight: theme.type.bodyStrong.lineHeight,
    justifyContent: 'center',
  },
  captionLine: {
    minHeight: theme.type.caption.lineHeight,
    justifyContent: 'center',
  },
  section: {
    gap: theme.spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
}));
