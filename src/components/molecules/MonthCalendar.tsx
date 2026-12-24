import { WEEK_STARTS_ON } from '#domain/week';
import React, { useState } from 'react';
import { View } from 'react-native';
import {
  Calendar,
  type DateData,
  type CalendarProps,
} from 'react-native-calendars';
import { addMonths } from 'date-fns';
import { StyleSheet, withUnistyles } from 'react-native-unistyles';
import { AppPressable } from '#components/atoms/AppPressable';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { IconButton } from '#components/atoms/IconButton';
import { Text, type TextTone } from '#components/atoms/Text';
import { kitTestIDs } from '#components/testIDs';
import { useThemeEpoch } from '#hooks/ui/useThemeEpoch';
import { useTranslation } from '#i18n';
import { todayKey } from '#utils/dateUtils';
import { fromDateKey, toDateKey } from '#domain/dateKey';
import {
  formatCalendarMonthShort,
  formatCalendarMonthYear,
  formatWeekdayShort,
  formatYear,
} from '#utils/formatters/date';

const ThemedCalendar = withUnistyles(Calendar, theme => ({
  theme: {
    backgroundColor: theme.colors.background,
    calendarBackground: theme.colors.background,
    selectedDayBackgroundColor: theme.colors.primary,
    selectedDayTextColor: theme.colors.onPrimary,
    todayTextColor: theme.colors.primaryText,
    dayTextColor: theme.colors.textPrimary,
    textDisabledColor: theme.colors.textTertiary,
    dotColor: theme.colors.primary,
    selectedDotColor: theme.colors.onPrimary,
    textDayFontSize: 14,
  },
}));

/** A month as its first day's key, which the calendar opens on. */
const monthOf = (key: string) => `${key.slice(0, 7)}-01`;
const shiftMonths = (month: string, by: number) =>
  toDateKey(addMonths(fromDateKey(month), by));
const monthKey = (year: number, monthIndex: number) =>
  toDateKey(new Date(year, monthIndex, 1));

const MONTH_ROWS = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [9, 10, 11],
];
function monthTone(month: {
  shown: boolean;
  enabled: boolean;
  current: boolean;
}): TextTone {
  if (month.shown) return 'onPrimary';
  if (!month.enabled) return 'tertiary';
  if (month.current) return 'accent';
  return 'primary';
}

// 31 December 2023 is a Sunday, day 0: the row starts at the app's first day.
const WEEK = [0, 1, 2, 3, 4, 5, 6].map(
  day => new Date(2023, 11, 31 + WEEK_STARTS_ON + day),
);

/**
 * The library's header, cut to the day names: the month row above pages, so
 * its arrows and title, hidden from screen readers, would only repeat it.
 */
const WeekdayRow: React.FC<{ testID?: string }> = ({ testID }) => (
  <View
    style={styles.weekdays}
    testID={testID}
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    {WEEK.map(day => (
      <Text
        key={day.getDay()}
        role="footnote"
        tone="secondary"
        style={styles.weekday}
      >
        {formatWeekdayShort(day)}
      </Text>
    ))}
  </View>
);

interface MonthCalendarProps {
  /** The day shown selected, and the month it opens on; today's when none. */
  selectedDate: Date | null;
  onSelectDate: (date: Date) => void;
  /** Days carrying a dot (YYYY-MM-DD), such as a meal plan's planned days. */
  markedDays?: ReadonlySet<string>;
  minDate?: Date;
  maxDate?: Date;
  testID?: string;
}

/**
 * The app's one month calendar: the meal plan's, and every date field's. Its
 * title opens the months of a year, so a date years out is a few taps away.
 */
export const MonthCalendar: React.FC<MonthCalendarProps> = ({
  selectedDate,
  onSelectDate,
  markedDays,
  minDate,
  maxDate,
  testID,
}) => {
  const { t } = useTranslation('common');
  const selectedKey = selectedDate ? toDateKey(selectedDate) : undefined;
  const minKey = minDate ? toDateKey(minDate) : undefined;
  const maxKey = maxDate ? toDateKey(maxDate) : undefined;
  // react-native-calendars builds its styles from `theme` once, at mount.
  const themeEpoch = useThemeEpoch();
  // The calendar follows `initialDate` whenever it changes, and opens on it.
  const [shownMonth, setShownMonth] = useState(() =>
    monthOf(selectedKey ?? todayKey()),
  );
  // While set, the months of this year stand in for the days.
  const [pickingYear, setPickingYear] = useState<number | null>(null);

  // A month opens when any of its days can be picked; keys order as dates do.
  const opens = (month: string) =>
    (!minKey || month >= monthOf(minKey)) && (!maxKey || month <= maxKey);
  // A year opens unless it ends before the first day or starts after the last.
  const yearOpens = (year: number) =>
    (!minKey || monthKey(year, 11) >= monthOf(minKey)) &&
    (!maxKey || monthKey(year, 0) <= maxKey);

  const step = (by: number) => {
    if (pickingYear === null) setShownMonth(month => shiftMonths(month, by));
    else setPickingYear(year => (year === null ? year : year + by));
  };
  const canStep = (by: number) =>
    pickingYear === null
      ? opens(shiftMonths(shownMonth, by))
      : yearOpens(pickingYear + by);

  const shown = fromDateKey(shownMonth);
  const title =
    pickingYear === null
      ? formatCalendarMonthYear(shown)
      : formatYear(new Date(pickingYear, 0, 1));
  const thisMonth = monthOf(todayKey());

  const handleDayPress = (day: DateData) => {
    onSelectDate(fromDateKey(day.dateString));
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <IconButton
          name="chevron-back"
          size="sm"
          tone="primary"
          onPress={() => step(-1)}
          disabled={!canStep(-1)}
          accessibilityLabel={
            pickingYear === null
              ? t('a11y.previousMonth')
              : t('a11y.previousYear')
          }
          {...(testID ? { testID: kitTestIDs.calendarPrevious(testID) } : {})}
        />
        <AppPressable
          onPress={() =>
            setPickingYear(pickingYear === null ? shown.getFullYear() : null)
          }
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityHint={t('a11y.chooseMonthAndYear')}
          accessibilityState={{ expanded: pickingYear !== null }}
          style={styles.title}
          {...(testID ? { testID: kitTestIDs.calendarTitle(testID) } : {})}
        >
          <Text role="bodyStrong">{title}</Text>
          <ExpandChevron expanded={pickingYear !== null} size="xs" />
        </AppPressable>
        <IconButton
          name="chevron-forward"
          size="sm"
          tone="primary"
          onPress={() => step(1)}
          disabled={!canStep(1)}
          accessibilityLabel={
            pickingYear === null ? t('a11y.nextMonth') : t('a11y.nextYear')
          }
          {...(testID ? { testID: kitTestIDs.calendarNext(testID) } : {})}
        />
      </View>

      {pickingYear === null ? (
        <ThemedCalendar
          key={themeEpoch}
          initialDate={shownMonth}
          // A day of a neighbouring month pages there itself.
          onMonthChange={(month: DateData) =>
            setShownMonth(monthOf(month.dateString))
          }
          onDayPress={handleDayPress}
          customHeader={WeekdayRow}
          uniProps={theme => ({
            markedDates: (() => {
              const marks: NonNullable<CalendarProps['markedDates']> = {};
              markedDays?.forEach(key => {
                marks[key] = { marked: true, dotColor: theme.colors.primary };
              });
              if (selectedKey) {
                marks[selectedKey] = {
                  ...marks[selectedKey],
                  selected: true,
                  selectedColor: theme.colors.primary,
                  selectedTextColor: theme.colors.onPrimary,
                };
              }
              return marks;
            })(),
          })}
          markingType="dot"
          firstDay={WEEK_STARTS_ON}
          enableSwipeMonths={false}
          minDate={minKey}
          maxDate={maxKey}
          testID={testID}
        />
      ) : (
        <View style={styles.months}>
          {MONTH_ROWS.map(row => (
            <View key={row.join()} style={styles.monthRow}>
              {row.map(monthIndex => {
                const month = monthKey(pickingYear, monthIndex);
                const isShown = month === shownMonth;
                const enabled = opens(month);
                return (
                  <AppPressable
                    key={monthIndex}
                    onPress={() => {
                      setShownMonth(month);
                      setPickingYear(null);
                    }}
                    disabled={!enabled}
                    accessibilityRole="button"
                    accessibilityLabel={formatCalendarMonthYear(
                      fromDateKey(month),
                    )}
                    accessibilityState={{
                      selected: isShown,
                      disabled: !enabled,
                    }}
                    style={[styles.month, isShown && styles.shownMonth]}
                    {...(testID
                      ? {
                          testID: kitTestIDs.calendarMonth(
                            testID,
                            month.slice(0, 7),
                          ),
                        }
                      : {})}
                  >
                    <Text
                      role="label"
                      tone={monthTone({
                        shown: isShown,
                        enabled,
                        current: month === thisMonth,
                      })}
                    >
                      {formatCalendarMonthShort(fromDateKey(month))}
                    </Text>
                  </AppPressable>
                );
              })}
            </View>
          ))}
        </View>
      )}
    </View>
  );
};

MonthCalendar.displayName = 'MonthCalendar';

const styles = StyleSheet.create(theme => ({
  // The library paints the days on `background`; the month row and the
  // months sit on the same.
  container: {
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.xs,
    minHeight: theme.sizes.touchTarget.min,
    paddingHorizontal: theme.spacing.sm,
  },
  // Each column is a day cell's: the library lays a week out as seven
  // `flex: 1` cells.
  weekdays: {
    flexDirection: 'row',
    paddingVertical: theme.spacing.xs,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
  },
  months: {
    gap: theme.spacing.sm,
    padding: theme.spacing.sm,
  },
  monthRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  month: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.sizes.touchTarget.min,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  shownMonth: {
    backgroundColor: theme.colors.primary,
  },
}));
