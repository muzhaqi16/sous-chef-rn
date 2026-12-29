'use no memo';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { UsageRecord } from '#features/pantry/types';
import { PantryUsageHistory } from '../PantryUsageHistory';

const aRecord = (day: number): UsageRecord => ({
  id: String(day),
  usedAt: `2024-01-0${day}T12:00:00Z`,
  quantityUsed: 1,
  purpose: 'GENERAL',
  adjustmentKind: null,
  usageUnit: { symbol: 'L' },
  who: null,
  note: null,
  wasteReason: null,
  totalCost: null,
  statedAmount: null,
  isEstimated: false,
});

const onSeeAll = jest.fn();

/** The section over the days given, newest first, of `totalCount` in all. */
const showHistory = (days: readonly number[], totalCount = days.length) =>
  renderOnDevice(
    <PantryUsageHistory
      records={days.map(aRecord)}
      totalCount={totalCount}
      readingSystem="METRIC"
      onSeeAll={onSeeAll}
    />,
    { seed: [anAccount()] },
  );

describe('PantryUsageHistory', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows nothing while nothing is recorded', () => {
    showHistory([]);
    expect(screen.queryByText('History')).toBeNull();
  });

  it('shows the three newest lines, and the way to the rest', async () => {
    showHistory([5, 4, 3, 2, 1], 87);

    expect(screen.getByText('History')).toBeTruthy();
    expect(
      screen.getAllByText(/2024/).map(({ props }) => props.children),
    ).toEqual(['Jan 5, 2024', 'Jan 4, 2024', 'Jan 3, 2024']);

    await userEvent.setup().press(screen.getByText('See all'));
    expect(onSeeAll).toHaveBeenCalledTimes(1);
  });

  it('offers no more when every line shows', () => {
    showHistory([2, 1]);
    expect(screen.queryByText('See all')).toBeNull();
  });
});
