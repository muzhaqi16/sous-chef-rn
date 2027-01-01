import React, {
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  useWindowDimensions,
  View,
  type DimensionValue,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import type { ScreenRefresh } from '#components/templates/Screen';
import { MealScroll } from '#features/mealPlan/components/DayMealList';
import { useScrollClearance } from '#hooks/ui/useScrollClearance';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';

/**
 * The windows two and three days fit across: each with the 328 a meal's row
 * needs to read as on a phone, the gaps between them and the page's margins.
 */
const TWO_ACROSS = 704;
const THREE_ACROSS = 1048;

const dayWidthIn = (windowWidth: number): DimensionValue =>
  windowWidth >= THREE_ACROSS
    ? '33.33%'
    : windowWidth >= TWO_ACROSS
    ? '50%'
    : '100%';

export interface WeekDaysHandle {
  /** Brings a day of the week into view. */
  showDay: (key: string) => void;
}

interface WeekDaysProps {
  ref?: React.Ref<WeekDaysHandle>;
  /** The week's days as `YYYY-MM-DD` keys, in order. */
  days: readonly string[];
  /** The day a week opens on; one of another week opens this one at its top. */
  opensOn: string;
  renderDay: (key: string) => React.ReactNode;
  /** Scrolls with the days, above them. */
  header?: React.ReactNode;
  refresh?: ScreenRefresh;
}

/**
 * A week's days in reading order, as many on a line as fit with each meal's row
 * as wide as on a phone. The widths are styles, so turning the device moves the
 * days and mounts none of them again.
 */
export const WeekDays: React.FC<WeekDaysProps> = ({
  ref,
  days,
  opensOn,
  renderDay,
  header,
  refresh,
}) => {
  const scrollClearance = useScrollClearance();
  // Not Unistyles' `rt.screen`: on Android 10 and older that is the whole
  // display, in split screen too. (react-native-unistyles 3.9.2)
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const dayRefs = useRef(new Map<string, ViewInstance>());

  const showDay = (key: string, animated: boolean) => {
    const scroller = scrollRef.current;
    const day = dayRefs.current.get(key);
    if (!scroller || !day) return;
    const frame = scroller.getBoundingClientRect();
    const { top, bottom } = day.getBoundingClientRect();
    if (top >= frame.top && bottom <= frame.bottom - scrollClearance) return;
    scroller.scrollTo({ y: scroller.scrollTop + top - frame.top, animated });
  };
  useImperativeHandle(ref, () => ({ showDay: key => showDay(key, true) }));

  const [firstDay] = days;
  const openWeek = useEffectEvent(() => {
    if (days.includes(opensOn)) showDay(opensOn, false);
    else scrollRef.current?.scrollTo({ y: 0, animated: false });
  });
  useLayoutEffect(() => openWeek(), [firstDay]);

  return (
    <MealScroll
      ref={view => {
        scrollRef.current = view;
      }}
      width="window"
      testID={mealPlanTestIDs.weekDays}
      refresh={refresh}
    >
      {header}
      <View style={styles.week}>
        {days.map(key => (
          <View
            key={key}
            ref={view => {
              if (!view) return;
              const shown = dayRefs.current;
              shown.set(key, view);
              return () => {
                shown.delete(key);
              };
            }}
            collapsable={false}
            style={styles.day(dayWidthIn(width))}
            testID={mealPlanTestIDs.weekDay(key)}
          >
            {renderDay(key)}
          </View>
        ))}
      </View>
    </MealScroll>
  );
};

const styles = StyleSheet.create(theme => ({
  // Each day holds half the gap on either side, so a line's days share its
  // width evenly; the week steps out of its outer halves. A day is as tall as
  // its own meals, which is what has to fit for it to be in view.
  week: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    marginHorizontal: -theme.layout.stackGap / 2,
    rowGap: theme.layout.sectionGap,
  },
  day: (width: DimensionValue) => ({
    width,
    paddingHorizontal: theme.layout.stackGap / 2,
    gap: theme.spacing.sm,
  }),
}));
