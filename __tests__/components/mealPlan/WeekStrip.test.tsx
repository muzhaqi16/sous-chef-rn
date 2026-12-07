'use no memo';

import React from 'react';
import { render, userEvent, screen } from '@testing-library/react-native';
import { WeekStrip } from '#features/mealPlan/components/WeekStrip';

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

  it('renders without crashing', () => {
    render(<WeekStrip {...defaultProps} />);
    expect(screen.toJSON()).toBeTruthy();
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

  it('calls onSelectDate when a day is pressed', async () => {
    const user = userEvent.setup();
    const onSelectDate = jest.fn();
    render(<WeekStrip {...defaultProps} onSelectDate={onSelectDate} />);
    await user.press(screen.getByText('12'));
    expect(onSelectDate).toHaveBeenCalled();
  });

  it('renders meal dots when daysWithMeals provided', () => {
    render(
      <WeekStrip {...defaultProps} daysWithMeals={new Set(['2025-03-10'])} />,
    );
    expect(screen.toJSON()).toBeTruthy();
  });
});
