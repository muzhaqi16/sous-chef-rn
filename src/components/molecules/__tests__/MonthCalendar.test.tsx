import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import { StyleSheet, UnistyleDependency } from 'react-native-unistyles';
import { kitTestIDs } from '#components/testIDs';
import { MonthCalendar } from '../MonthCalendar';

const CALENDAR = 'calendar';
const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const title = () => screen.getByTestId(kitTestIDs.calendarTitle(CALENDAR));

/** Unistyles' native side reports a theme commit to what listens for one. */
const commitThemeChange = () => {
  const [listening] = jest.mocked(StyleSheet.addChangeListener).mock.calls;
  if (!listening) throw new Error('Nothing listens for theme commits');
  act(() => listening[0]([UnistyleDependency.Theme]));
};

describe('MonthCalendar', () => {
  it('stays on the month paged to when a theme change remounts it', () => {
    const props = {
      selectedDate: new Date(2026, 9, 22),
      onSelectDate: jest.fn(),
      testID: CALENDAR,
    };
    render(<MonthCalendar {...props} />);
    press(kitTestIDs.calendarNext(CALENDAR));
    press(kitTestIDs.calendarNext(CALENDAR));
    expect(screen.getByText('December 2026')).toBeTruthy();

    commitThemeChange();

    expect(screen.getByText('December 2026')).toBeTruthy();
  });

  // A dry or canned good's date is two or three years out: its title opens
  // the months, which page by year.
  it('reaches a day years out through its months', () => {
    const onSelectDate = jest.fn();
    render(
      <MonthCalendar
        selectedDate={new Date(2026, 10, 30)}
        onSelectDate={onSelectDate}
        testID={CALENDAR}
      />,
    );

    fireEvent.press(title());
    expect(screen.getByText('2026')).toBeTruthy();
    press(kitTestIDs.calendarNext(CALENDAR));
    press(kitTestIDs.calendarNext(CALENDAR));
    press(kitTestIDs.calendarMonth(CALENDAR, '2028-08'));

    expect(screen.getByText('August 2028')).toBeTruthy();
    press(`${CALENDAR}.day_2028-08-15`);
    expect(onSelectDate).toHaveBeenCalledWith(new Date(2028, 7, 15));
  });

  it('closes its months from the title, on the month it showed', () => {
    render(
      <MonthCalendar
        selectedDate={new Date(2026, 10, 30)}
        onSelectDate={jest.fn()}
        testID={CALENDAR}
      />,
    );

    fireEvent.press(title());
    press(kitTestIDs.calendarNext(CALENDAR));
    fireEvent.press(title());

    expect(screen.getByText('November 2026')).toBeTruthy();
  });

  it('offers no month or year wholly before its first day', () => {
    render(
      <MonthCalendar
        selectedDate={new Date(2026, 9, 22)}
        onSelectDate={jest.fn()}
        minDate={new Date(2026, 9, 22)}
        testID={CALENDAR}
      />,
    );
    expect(
      screen.getByTestId(kitTestIDs.calendarPrevious(CALENDAR)),
    ).toBeDisabled();

    fireEvent.press(title());

    expect(
      screen.getByTestId(kitTestIDs.calendarPrevious(CALENDAR)),
    ).toBeDisabled();
    expect(
      screen.getByTestId(kitTestIDs.calendarMonth(CALENDAR, '2026-09')),
    ).toBeDisabled();
    expect(
      screen.getByTestId(kitTestIDs.calendarMonth(CALENDAR, '2026-10')),
    ).toBeEnabled();
  });

  it('pages into a year whose open months fall inside it', () => {
    render(
      <MonthCalendar
        selectedDate={new Date(2025, 10, 1)}
        onSelectDate={jest.fn()}
        minDate={new Date(2026, 2, 10)}
        maxDate={new Date(2026, 4, 20)}
        testID={CALENDAR}
      />,
    );

    fireEvent.press(title());
    press(kitTestIDs.calendarNext(CALENDAR));

    expect(screen.getByText('2026')).toBeTruthy();
    expect(
      screen.getByTestId(kitTestIDs.calendarMonth(CALENDAR, '2026-04')),
    ).toBeEnabled();
    expect(
      screen.getByTestId(kitTestIDs.calendarNext(CALENDAR)),
    ).toBeDisabled();
  });

  it('offers no month or year wholly after its last day', () => {
    render(
      <MonthCalendar
        selectedDate={new Date(2026, 9, 22)}
        onSelectDate={jest.fn()}
        maxDate={new Date(2026, 10, 5)}
        testID={CALENDAR}
      />,
    );
    press(kitTestIDs.calendarNext(CALENDAR));
    expect(
      screen.getByTestId(kitTestIDs.calendarNext(CALENDAR)),
    ).toBeDisabled();

    fireEvent.press(title());

    expect(
      screen.getByTestId(kitTestIDs.calendarNext(CALENDAR)),
    ).toBeDisabled();
    expect(
      screen.getByTestId(kitTestIDs.calendarMonth(CALENDAR, '2026-12')),
    ).toBeDisabled();
  });
});
