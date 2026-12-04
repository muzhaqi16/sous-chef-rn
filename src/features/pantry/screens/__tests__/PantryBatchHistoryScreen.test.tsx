'use no memo';
import React from 'react';
import { screen } from '@testing-library/react-native';
import {
  landListSeed,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { BatchStatus } from '#graphql/generated/schemaTypes';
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

holdListsInReplica();

/** The stack's batches as the device holds them, in no particular order. */
function holdBatches(
  batches: Array<{
    id: string;
    batchNumber: number;
    quantity: number;
    status: BatchStatus;
    expiresOn?: string | null;
    depletedAt?: string | null;
  }>,
) {
  landListSeed(
    batches.map(b => ({
      __typename: 'PantryItemBatch',
      pantryItemId: 'pi1',
      id: b.id,
      batchNumber: b.batchNumber,
      quantity: b.quantity,
      status: b.status,
      expiresOn: b.expiresOn ?? null,
      depletedAt: b.depletedAt ?? null,
      costPerUnit: null,
      totalCost: null,
    })),
  );
}

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('PantryBatchHistoryScreen', () => {
  it('counts the active batches', async () => {
    holdBatches([
      { id: 'b3', batchNumber: 3, quantity: 1, status: BatchStatus.Wasted },
      { id: 'b2', batchNumber: 2, quantity: 3, status: BatchStatus.Active },
      { id: 'b1', batchNumber: 1, quantity: 5, status: BatchStatus.Active },
    ]);
    renderWithApollo(<PantryBatchHistoryScreen route={route} />);

    await drainTimers();
    expect(screen.getByText('2 active of 3')).toBeTruthy();
  });

  it('orders active batches by expiry, as the detail section does', async () => {
    // `BatchSection` shows active batches FIFO. Ordering by batchNumber here
    // reorders the rows the reader was looking at when they tapped View all.
    holdBatches([
      {
        id: 'b1',
        batchNumber: 1,
        quantity: 5,
        status: BatchStatus.Active,
        expiresOn: '2026-12-01',
      },
      {
        id: 'b2',
        batchNumber: 2,
        quantity: 3,
        status: BatchStatus.Active,
        expiresOn: '2026-09-01',
      },
    ]);
    renderWithApollo(<PantryBatchHistoryScreen route={route} />);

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
    holdBatches([
      {
        id: 'b1',
        batchNumber: 1,
        quantity: 0,
        status: BatchStatus.Wasted,
        depletedAt: '2026-08-31',
      },
    ]);
    renderWithApollo(<PantryBatchHistoryScreen route={route} />);

    // Date rendered in the runner's zone, so match the LABEL, not the day.
    await drainTimers();
    expect(screen.getByText(/^Wasted \w+ \d+$/)).toBeTruthy();
    expect(screen.queryByText(/^Depleted /)).toBeNull();
  });

  it('still says depleted for a batch that was used up', async () => {
    holdBatches([
      {
        id: 'b1',
        batchNumber: 1,
        quantity: 0,
        status: BatchStatus.Depleted,
        depletedAt: '2026-08-31',
      },
    ]);
    renderWithApollo(<PantryBatchHistoryScreen route={route} />);

    await drainTimers();
    expect(screen.getByText(/^Depleted \w+ \d+$/)).toBeTruthy();
  });

  it('shows the empty state when the item has no batches', async () => {
    renderWithApollo(<PantryBatchHistoryScreen route={route} />);

    await drainTimers();
    expect(screen.getByText('No batches yet')).toBeTruthy();
  });
});
