'use no memo';
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { EmptyDayState } from '../EmptyDayState';

jest.mock('date-fns', () => ({
  format: () => 'Monday, March 2',
}));

describe('EmptyDayState', () => {
  it('says nothing is planned and points to the + to add a meal', () => {
    render(<EmptyDayState selectedDate={new Date('2026-03-02')} canAdd />);

    expect(screen.getByText('No meals planned')).toBeVisible();
    expect(screen.getByText('Tap + to add a meal')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('gives no hint to add when the plan is read-only', () => {
    render(
      <EmptyDayState selectedDate={new Date('2026-03-02')} canAdd={false} />,
    );

    expect(screen.getByText('No meals planned')).toBeVisible();
    expect(screen.queryByText('Tap + to add a meal')).toBeNull();
  });
});
