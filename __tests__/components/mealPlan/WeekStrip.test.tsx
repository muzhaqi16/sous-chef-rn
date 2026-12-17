'use no memo';

import React from 'react';
import { Dimensions } from 'react-native';
import {
  act,
  fireEvent,
  render,
  userEvent,
  screen,
  within,
} from '@testing-library/react-native';
import {
  makeMutable,
  scrollTo,
  useAnimatedReaction,
  useScrollOffset,
  withTiming,
} from 'react-native-reanimated';
import { WeekStrip } from '#features/mealPlan/components/WeekStrip';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { toDateKey } from '#domain/dateKey';

const atFontScale = (fontScale: number) =>
  jest
    .spyOn(Dimensions, 'get')
    .mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });

describe('WeekStrip', () => {
  const baseDate = new Date('2025-03-10'); // Monday
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(baseDate);
    d.setDate(d.getDate() + i);
    return d;
  });

  const defaultProps = {
    weekDays,
    selectedDate: baseDate,
    onSelectDate: jest.fn(),
    onPrevWeek: jest.fn(),
    onNextWeek: jest.fn(),
  };

  // Jest's window reports a font scale of 2: a phone at the default size is 1.
  beforeEach(() => {
    atFontScale(1);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('renders 7 day numbers', () => {
    render(<WeekStrip {...defaultProps} />);
    expect(screen.getByText('10')).toBeTruthy();
    expect(screen.getByText('11')).toBeTruthy();
    expect(screen.getByText('12')).toBeTruthy();
  });

  it('renders day labels', () => {
    render(<WeekStrip {...defaultProps} />);
    expect(screen.getByText('Mon')).toBeTruthy();
    expect(screen.getByText('Tue')).toBeTruthy();
  });

  it('tells a screen reader which day is selected', () => {
    const localWeek = Array.from(
      { length: 7 },
      (_, i) => new Date(2025, 2, 10 + i),
    );
    render(
      <WeekStrip
        {...defaultProps}
        weekDays={localWeek}
        selectedDate={new Date(2025, 2, 10)}
      />,
    );
    expect(screen.getByRole('button', { name: /^Mon/ })).toBeSelected();
    expect(screen.getByRole('button', { name: /^Tue/ })).not.toBeSelected();
  });

  // The dot under a day with meals is drawn only, so the day says it in words.
  it('tells a screen reader which days have meals planned', () => {
    const localWeek = Array.from(
      { length: 7 },
      (_, i) => new Date(2025, 2, 10 + i),
    );
    const [, tuesday] = localWeek;
    if (!tuesday) throw new Error('a week has seven days');
    render(
      <WeekStrip
        {...defaultProps}
        weekDays={localWeek}
        selectedDate={new Date(2025, 2, 10)}
        daysWithMeals={new Set([toDateKey(tuesday)])}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Tue 11, meals planned' }),
    ).toBeOnTheScreen();
    expect(
      screen.getAllByRole('button', { name: /meals planned/ }),
    ).toHaveLength(1);
  });

  it('calls onSelectDate when a day is pressed', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();
    render(<WeekStrip {...defaultProps} onSelectDate={onSelectDate} />);
    await user.press(screen.getByText('12'));
    expect(onSelectDate).toHaveBeenCalled();
  });

  it('says a day outside the plan cannot be picked, and ignores its press', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();
    const localWeek = Array.from(
      { length: 7 },
      (_, i) => new Date(2025, 2, 10 + i),
    );
    render(
      <WeekStrip
        {...defaultProps}
        weekDays={localWeek}
        selectedDate={new Date(2025, 2, 12)}
        minDate={new Date(2025, 2, 11)}
        onSelectDate={onSelectDate}
      />,
    );

    const monday = screen.getByRole('button', { name: /^Mon/ });
    expect(monday).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Tue/ })).toBeEnabled();
    await user.press(monday);
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  // Seven days and two arrows leave each day under the floor's width on a
  // phone, so a day takes the touch across its share of the row; an equal
  // share would squeeze a wide name onto two lines ("Mo/n").
  it('takes a day pressed anywhere in its share of the row, never narrower than its name', () => {
    render(<WeekStrip {...defaultProps} />);

    for (const day of screen.getAllByRole('button', {
      name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/,
    })) {
      expect(day).toHaveStyle({ flexGrow: 1 });
      expect(day).not.toHaveStyle({ flex: 1 });
      expect(day).not.toHaveStyle({ flexBasis: 0 });
    }
    expect(screen.queryByTestId(mealPlanTestIDs.weekStripDays)).toBeNull();
  });

  // At enlarged text seven days outgrow the row, so they scroll instead of
  // being cut off at its end.
  describe('with enlarged text', () => {
    beforeEach(() => {
      atFontScale(2);
    });

    it('scrolls the days', () => {
      render(<WeekStrip {...defaultProps} />);

      const days = screen.getByTestId(mealPlanTestIDs.weekStripDays);
      expect(days).toHaveProp('horizontal', true);
      expect(
        within(days).getAllByRole('button', {
          name: /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/,
        }),
      ).toHaveLength(7);
    });

    // The mock runs no worklets, so this plays the UI thread: each reaction
    // runs when what it prepares changes, and the strip's offset is set by
    // hand. A day's slot is 100 wide in a 300-wide strip, so it scrolls 0-400.
    // The mock's `withTiming` lands at once, so a glide shows as its request.
    it('glides a picked day into view after the days were scrolled by hand', () => {
      jest.useFakeTimers();
      const reactions: {
        prepare: () => unknown;
        react: (value: unknown, previous: unknown) => void;
      }[] = [];
      jest.mocked(useAnimatedReaction).mockImplementation((prepare, react) => {
        reactions.push({ prepare, react });
      });
      const offset = makeMutable(0);
      jest.mocked(useScrollOffset).mockReturnValue(offset);
      // The reactions registered by the last render, and what each last saw.
      const seen = new Map<number, unknown>();
      const runUiThread = () => {
        const current = reactions.slice(-2);
        for (let changed = true; changed; ) {
          changed = false;
          current.forEach((reaction, slot) => {
            const value = reaction.prepare();
            const previous = seen.has(slot) ? seen.get(slot) : null;
            if (value === previous) return;
            seen.set(slot, value);
            reaction.react(value, previous);
            changed = true;
          });
        }
      };
      const scrolledTo = () =>
        jest
          .mocked(scrollTo)
          .mock.calls.flatMap(([, x]) => (typeof x === 'number' ? [x] : []));
      const localWeek = Array.from(
        { length: 7 },
        (_, i) => new Date(2025, 2, 10 + i),
      );
      const [monday, tuesday] = localWeek;
      if (!monday || !tuesday) throw new Error('a week has seven days');

      const { rerender } = render(
        <WeekStrip
          {...defaultProps}
          weekDays={localWeek}
          selectedDate={monday}
        />,
      );
      const strip = screen.getByTestId(mealPlanTestIDs.weekStripDays);
      fireEvent(strip, 'layout', {
        nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 60 } },
      });
      fireEvent(strip, 'contentSizeChange', 700, 60);
      localWeek.forEach((day, i) =>
        fireEvent(
          screen.getByTestId(mealPlanTestIDs.weekStripDay(toDateKey(day))),
          'layout',
          {
            nativeEvent: {
              layout: { x: i * 100, y: 0, width: 100, height: 60 },
            },
          },
        ),
      );
      act(() => jest.runOnlyPendingTimers());
      runUiThread();
      // First paint places the strip without a glide.
      expect(scrolledTo().at(-1)).toBe(0);
      expect(withTiming).not.toHaveBeenCalled();

      // Swiped to the end, then Tuesday picked: it rests where Monday did.
      offset.set(400);
      rerender(
        <WeekStrip
          {...defaultProps}
          weekDays={localWeek}
          selectedDate={tuesday}
        />,
      );
      act(() => jest.runOnlyPendingTimers());
      runUiThread();

      expect(withTiming).toHaveBeenCalledWith(
        0,
        expect.objectContaining({ duration: expect.any(Number) }),
        expect.any(Function),
      );
      jest.useRealTimers();
    });

    it('still selects the day pressed', async () => {
      const user = userEvent.setup();
      const onSelectDate = jest.fn();
      render(<WeekStrip {...defaultProps} onSelectDate={onSelectDate} />);

      await user.press(screen.getByText('12'));

      expect(onSelectDate).toHaveBeenCalledWith(
        weekDays.find(day => day.getDate() === 12),
      );
    });
  });
});
