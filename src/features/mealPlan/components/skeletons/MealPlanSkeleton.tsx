import React from 'react';
import { View, ScrollView } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Card } from '#components/atoms/Card';
import { SkeletonBase } from '#components/atoms/Skeleton/SkeletonBase';
import { MealPlanItemCardSkeleton } from '#features/mealPlan/ui/MealPlanItemCardSkeleton';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import { Icon } from '#components/atoms/Icon';
import { addDays, isToday, startOfWeek } from 'date-fns';
import { WEEK_STARTS_ON } from '#domain/week';
import { toDateKey } from '#domain/dateKey';
import { useTranslation } from '#i18n';
import { commonStyles } from '#styles/commonStyles';
import { dayPaneStyles } from '#features/mealPlan/components/dayPaneStyles';
import type { NutritionPane } from '#features/mealPlan/components/useNutritionPane';

interface MealPlanSkeletonProps {
  pane: NutritionPane;
  /** Date keys of the days holding a meal: each draws the strip's dot. */
  daysWithMeals: ReadonlySet<string>;
}

/** Stands on the nutrition's panel while its figures are on their way. */
export const NutritionFiguresSkeleton: React.FC = () => {
  const { t } = useTranslation('mealPlan');
  return (
    <View
      accessible
      accessibilityLabel={t('labels.loading')}
      accessibilityState={{ busy: true }}
      style={styles.panel}
    >
      {Array.from({ length: 3 }, (_, partIndex) => (
        <View key={partIndex} style={styles.panelPart}>
          <SkeletonBase width={120} height={14} borderRadius={4} />
          <SkeletonBase width="100%" height={40} borderRadius={4} />
        </View>
      ))}
    </View>
  );
};

/** Mirrors MealPlanMain's fixed calendar and scrolling meal sections. */
export const MealPlanSkeleton: React.FC<MealPlanSkeletonProps> = ({
  pane,
  daysWithMeals,
}) => {
  const scrollClearance = useScrollClearance();
  // The strip opens on today's week (`useMealPlanCalendar`).
  const weekStart = startOfWeek(new Date(), { weekStartsOn: WEEK_STARTS_ON });
  const week = Array.from({ length: 7 }, (_, index) =>
    addDays(weekStart, index),
  );
  const column = pane.isOpen ? null : commonStyles.pageColumn;
  const sections = Array.from({ length: 4 }, (_, sectionIndex) => (
    <View key={sectionIndex}>
      <View style={styles.sectionHeader}>
        <View style={styles.headingLine}>
          <SkeletonBase width={60} height={16} borderRadius={4} />
        </View>
        {pane.hasRoom ? null : (
          <SkeletonBase width={20} height={20} borderRadius={10} />
        )}
      </View>
      {pane.hasRoom ? (
        <View style={dayPaneStyles.place} />
      ) : (
        <MealPlanItemCardSkeleton />
      )}
    </View>
  ));
  return (
    <View style={styles.container}>
      <View style={[column, styles.weekStrip]}>
        <View style={styles.arrowButton}>
          <Icon name="chevron-back" size="sm" tone="border" />
        </View>

        <View style={styles.daysRow}>
          {week.map(day => {
            const selected = isToday(day);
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

      <ScrollView
        style={styles.list}
        contentContainerStyle={[column, styles.listContent(scrollClearance)]}
        showsVerticalScrollIndicator={false}
      >
        {pane.isOpen ? (
          <View style={dayPaneStyles.panes}>
            <View style={[dayPaneStyles.meals, dayPaneStyles.mealsBesidePane]}>
              {sections}
            </View>
            <View style={dayPaneStyles.sidePane}>
              <View style={styles.headingLine}>
                <SkeletonBase width={140} height={16} borderRadius={4} />
              </View>
              <Card radius="xl">
                <NutritionFiguresSkeleton />
              </Card>
            </View>
          </View>
        ) : (
          <>
            <View style={styles.nutritionHeader}>
              <View style={styles.headingLine}>
                <SkeletonBase width={140} height={16} borderRadius={4} />
              </View>
              <View style={styles.nutritionHeaderRight}>
                <SkeletonBase width={80} height={14} borderRadius={4} />
                <Icon
                  name={pane.hasRoom ? 'chevron-forward' : 'chevron-down'}
                  size="sm"
                  tone="border"
                />
              </View>
            </View>
            {sections}
          </>
        )}
      </ScrollView>
    </View>
  );
};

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
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  dayItem: {
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
    flexGrow: 1,
    maxWidth: 40,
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
  panel: {
    gap: theme.spacing.lg,
  },
  panelPart: {
    gap: theme.spacing.sm,
  },
  headingLine: {
    minHeight: theme.type.bodyStrong.lineHeight,
    justifyContent: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: theme.spacing.sm,
  },
}));
