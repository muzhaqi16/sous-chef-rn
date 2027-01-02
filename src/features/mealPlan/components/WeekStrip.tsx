import React from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { View, type LayoutChangeEvent } from 'react-native';
// RNGH's, so the strip scrolls inside the add-to-plan sheet too.
import { ScrollView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { isSameDay, isToday, isBefore, isAfter, startOfDay } from 'date-fns';
import { Text } from '#components/atoms/Text';
import { formatDayOfMonth, formatWeekdayShort } from '#utils/formatters/date';
import { toDateKey } from '#domain/dateKey';
import { useTranslation } from '#i18n';
import { useTextEnlarged } from '#hooks/ui/useTextEnlarged';
import { useScrollEdgeFades } from '#hooks/ui/useScrollEdgeFades';
import { useCenterActiveItem } from '#hooks/ui/useCenterActiveItem';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

const AnimatedDaysScrollView = Animated.createAnimatedComponent(ScrollView);

interface WeekStripProps {
  weekDays: Date[];
  selectedDate: Date;
  onSelectDate: (date: Date) => void;
  onPrevWeek: () => void;
  onNextWeek: () => void;
  daysWithMeals?: Set<string>;
  canGoPrev?: boolean;
  canGoNext?: boolean;
  minDate?: Date;
  maxDate?: Date;
}

export const WeekStrip: React.FC<WeekStripProps> = ({
  weekDays,
  selectedDate,
  onSelectDate,
  onPrevWeek,
  onNextWeek,
  daysWithMeals,
  canGoPrev = true,
  canGoNext = true,
  minDate,
  maxDate,
}) => {
  const { t } = useTranslation('mealPlan');
  const textEnlarged = useTextEnlarged();
  const isDayDisabled = (day: Date) => {
    const dayStart = startOfDay(day);
    if (minDate && isBefore(dayStart, startOfDay(minDate))) return true;
    if (maxDate && isAfter(dayStart, startOfDay(maxDate))) return true;
    return false;
  };

  const renderDay = (
    day: Date,
    onLayout?: (event: LayoutChangeEvent) => void,
  ) => {
    const isSelected = isSameDay(day, selectedDate);
    const isCurrentDay = isToday(day);
    const dateKey = toDateKey(day);
    const hasMeals = daysWithMeals?.has(dateKey);
    const disabled = isDayDisabled(day);
    const weekday = formatWeekdayShort(day);
    const dayOfMonth = formatDayOfMonth(day);

    return (
      <AppPressable
        key={dateKey}
        onPress={() => onSelectDate(day)}
        disabled={disabled}
        // The meals dot is drawn only, so its day says it in words.
        accessibilityLabel={
          hasMeals
            ? t('weekStrip.dayWithMeals', { weekday, day: dayOfMonth })
            : undefined
        }
        accessibilityState={{ selected: isSelected }}
        style={textEnlarged ? styles.daySlotScrolling : styles.daySlot}
        testID={mealPlanTestIDs.weekStripDay(dateKey)}
        onLayout={onLayout}
      >
        <View
          style={[
            styles.dayItem,
            textEnlarged ? styles.dayItemScrolling : styles.dayItemFitted,
            isSelected && styles.dayItemSelected,
            disabled && styles.dayItemDisabled,
          ]}
        >
          <Text
            role="label"
            style={[
              styles.dayLabel,
              isSelected && styles.dayLabelSelected,
              isCurrentDay && !isSelected && styles.dayLabelToday,
              disabled && styles.dayLabelDisabled,
            ]}
          >
            {weekday}
          </Text>
          <Text
            role="bodyStrong"
            style={[
              styles.dayNumber,
              isSelected && styles.dayNumberSelected,
              isCurrentDay && !isSelected && styles.dayNumberToday,
              disabled && styles.dayNumberDisabled,
            ]}
          >
            {dayOfMonth}
          </Text>
          {!!hasMeals && (
            <View
              style={[styles.mealDot, isSelected && styles.mealDotSelected]}
            />
          )}
        </View>
      </AppPressable>
    );
  };

  return (
    <View style={styles.container} testID={mealPlanTestIDs.weekStrip}>
      <IconButton
        name="chevron-back"
        size="sm"
        tone="textSecondary"
        onPress={onPrevWeek}
        disabled={!canGoPrev}
        accessibilityLabel={t('a11y.previousWeek')}
        style={styles.arrowButton}
      />

      {textEnlarged ? (
        <ScrollingDays
          days={weekDays}
          selectedKey={toDateKey(selectedDate)}
          renderDay={renderDay}
        />
      ) : (
        <View style={styles.daysRow}>
          {weekDays.map(day => renderDay(day))}
        </View>
      )}

      <IconButton
        name="chevron-forward"
        size="sm"
        tone="textSecondary"
        onPress={onNextWeek}
        disabled={!canGoNext}
        accessibilityLabel={t('a11y.nextWeek')}
        style={styles.arrowButton}
      />
    </View>
  );
};

WeekStrip.displayName = 'WeekStrip';

interface ScrollingDaysProps {
  days: Date[];
  selectedKey: string;
  renderDay: (
    day: Date,
    onLayout: (event: LayoutChangeEvent) => void,
  ) => React.ReactNode;
}

/**
 * Enlarged text makes seven days wider than the row: they scroll, filling the
 * row while they fit, and the selected day is kept in view.
 */
const ScrollingDays: React.FC<ScrollingDaysProps> = ({
  days,
  selectedKey,
  renderDay,
}) => {
  const { metrics, onContentSizeChange, onLayout } = useScrollEdgeFades(false);
  const { onItemLayout, animatedRef } = useCenterActiveItem({
    activeKey: selectedKey,
    metrics,
  });

  return (
    <AnimatedDaysScrollView
      ref={animatedRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.daysRow}
      contentContainerStyle={styles.daysScrolling}
      onLayout={onLayout}
      onContentSizeChange={onContentSizeChange}
      testID={mealPlanTestIDs.weekStripDays}
    >
      {days.map(day =>
        renderDay(day, event => onItemLayout(toDateKey(day), event)),
      )}
    </AnimatedDaysScrollView>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
  },
  arrowButton: {
    padding: theme.spacing.xs,
  },
  daysRow: {
    flex: 1,
    flexDirection: 'row',
  },
  // Each day takes the touch across its share of the row: its name's width plus
  // an equal part of what is left. The drawn day is centred in it and holds no
  // minimum: in a sheet on a narrow phone seven full days don't fit.
  daySlot: {
    flexGrow: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  // Scrolling, a day is never narrower than its name.
  daySlotScrolling: {
    flexGrow: 1,
    alignItems: 'center',
  },
  // Scrolling, the days still fill the row while they fit.
  daysScrolling: {
    flexGrow: 1,
  },
  dayItem: {
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
  },
  dayItemFitted: {
    flexGrow: 1,
    maxWidth: 40,
  },
  dayItemScrolling: {
    paddingHorizontal: theme.spacing.sm,
    minWidth: 40,
  },
  // The radius comes with the fill: on Android, a fill added later to a view
  // that already had the radius is drawn square.
  dayItemSelected: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radii.lg,
    borderCurve: 'continuous',
  },
  dayItemDisabled: {
    opacity: 0.35,
  },
  dayLabel: {
    color: theme.colors.textSecondary,
    marginBottom: theme.spacing['2xs'],
  },
  dayLabelSelected: {
    color: theme.colors.onPrimary,
  },
  dayLabelToday: {
    color: theme.colors.primaryText,
  },
  dayLabelDisabled: {
    color: theme.colors.textTertiary,
  },
  dayNumber: {
    color: theme.colors.textPrimary,
  },
  dayNumberSelected: {
    color: theme.colors.onPrimary,
  },
  dayNumberToday: {
    color: theme.colors.primaryText,
  },
  dayNumberDisabled: {
    color: theme.colors.textTertiary,
  },
  mealDot: {
    width: 5,
    height: 5,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primary,
    marginTop: theme.spacing['2xsPlus'],
  },
  mealDotSelected: {
    backgroundColor: theme.colors.surface,
  },
}));
