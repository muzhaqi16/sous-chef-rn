'use no memo';
import React from 'react';
import { screen } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { PantryBatchHistoryScreen } from '../PantryBatchHistoryScreen';

// Its repeating diagnostics timer never drains: 0 is the hook's own off switch.
jest.mock('#hooks/performance/useFlashListPerformance', () => {
  const actual = jest.requireActual(
    '#hooks/performance/useFlashListPerformance',
  );
  return {
    ...actual,
    useFlashListPerformance: (list: unknown, options: object) =>
      actual.useFlashListPerformance(list, { ...options, reportInterval: 0 }),
  };
});

// Its midnight timer re-arms itself, so a mounted watch never drains.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));

jest.mock('#hooks/navigation/useAppNavigation');

const route = {
  params: { pantryItemId: 'pi1', itemName: 'oregano', unitSymbol: 'bunch' },
};

/** The stack's batches as the device holds them, in no particular order. */
const stackWith = (...batches: PantryItemBatchSeed[]) =>
  aPantry({ id: 'p1', items: [aPantryItem({ id: 'pi1', batches })] });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PantryBatchHistoryScreen', () => {
  it('counts the active batches', async () => {
    renderOnDevice(<PantryBatchHistoryScreen route={route} />, {
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b3',
            batchNumber: 3,
            quantity: 1,
            status: 'WASTED',
          }),
          aPantryItemBatch({ id: 'b2', batchNumber: 2, quantity: 3 }),
          aPantryItemBatch({ id: 'b1', batchNumber: 1, quantity: 5 }),
        ),
      ],
    });

    await drainTimers();
    expect(screen.getByText('2 active of 3')).toBeTruthy();
  });

  it('orders active batches by expiry, as the detail section does', async () => {
    // `BatchSection` shows active batches FIFO. Ordering by batchNumber here
    // reorders the rows the reader was looking at when they tapped View all.
    renderOnDevice(<PantryBatchHistoryScreen route={route} />, {
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            quantity: 5,
            expiresOn: '2026-12-01',
          }),
          aPantryItemBatch({
            id: 'b2',
            batchNumber: 2,
            quantity: 3,
            expiresOn: '2026-09-01',
          }),
        ),
      ],
    });

    await drainTimers();
    expect(screen.getByText('2 active of 2')).toBeTruthy();
    const rows = screen.getAllByText(/Batch #/);

    // #2 expires first, so it leads despite the lower batch number on #1.
    expect(rows.map(r => r.props.children)).toEqual(['Batch #2', 'Batch #1']);
  });

  it('names the event that emptied the batch, not always depletion', async () => {
    // `depletedAt` is when the batch reached zero, whichever way — so a WASTED
    // batch carries one too. Hardcoding the "Depleted" label put that word
    // directly under a "Wasted" badge on the same row.
    renderOnDevice(<PantryBatchHistoryScreen route={route} />, {
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            quantity: 0,
            status: 'WASTED',
            depletedAt: '2026-08-31',
          }),
        ),
      ],
    });

    // Date rendered in the runner's zone, so match the LABEL, not the day.
    await drainTimers();
    expect(screen.getByText(/^Wasted \w+ \d+$/)).toBeTruthy();
    expect(screen.queryByText(/^Depleted /)).toBeNull();
  });

  it('still says depleted for a batch that was used up', async () => {
    renderOnDevice(<PantryBatchHistoryScreen route={route} />, {
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            quantity: 0,
            status: 'DEPLETED',
            depletedAt: '2026-08-31',
          }),
        ),
      ],
    });

    await drainTimers();
    expect(screen.getByText(/^Depleted \w+ \d+$/)).toBeTruthy();
  });

  it('shows the empty state when the item has no batches', async () => {
    renderOnDevice(<PantryBatchHistoryScreen route={route} />, {
      seed: [stackWith()],
    });

    await drainTimers();
    expect(screen.getByText('No batches yet')).toBeTruthy();
  });
});
