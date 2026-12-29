'use no memo';
import { screen } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
} from '#/test-utils/builders/pantry';
import { renderScreenOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { BatchStatus } from '#entities/pantryItem/domain/pantryItem';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { pantryDetailScreens } from '../registration';

/** Every part the oregano stack has had. */
const openHistory = (options: Parameters<typeof renderScreenOnDevice>[2]) =>
  renderScreenOnDevice(
    pantryDetailScreens.PantryBatchHistory,
    {
      name: 'PantryBatchHistory',
      params: { pantryItemId: 'pi1', itemName: 'oregano', unitSymbol: 'bunch' },
    },
    options,
  );

/** The stack's batches as the device holds them, in no particular order. */
const stackWith = (...batches: PantryItemBatchSeed[]) =>
  aPantry({ id: 'p1', items: [aPantryItem({ id: 'pi1', batches })] });

describe('PantryBatchHistoryScreen', () => {
  it('counts the parts that are left', () => {
    openHistory({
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

    expect(screen.getByText('2 of 3 left')).toBeTruthy();
  });

  it('orders the parts in use by expiry, as the item page does', () => {
    openHistory({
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

    expect(screen.getByText('2 of 2 left')).toBeTruthy();
    // The 3 expire first, so they lead though they came in later.
    expect(
      screen.getAllByText(/^\d pc$/).map(({ props }) => props.children),
    ).toEqual(['3 pc', '5 pc']);
  });

  // `depletedAt` is when the part reached zero, whichever way it went.
  it.each<[BatchStatus, RegExp]>([
    ['WASTED', /^Threw out \w+ \d+, \d+$/],
    ['DEPLETED', /^Used up \w+ \d+, \d+$/],
  ])('says how a %s part went, and when', (status, said) => {
    openHistory({
      seed: [
        stackWith(
          aPantryItemBatch({
            id: 'b1',
            batchNumber: 1,
            quantity: 0,
            status,
            depletedAt: '2026-08-31',
          }),
        ),
      ],
    });

    expect(screen.getByText(said)).toBeTruthy();
    expect(screen.queryByTestId(pantryTestIDs.batchMenu('b1'))).toBeNull();
  });

  it('shows the empty state when nothing has come in', () => {
    openHistory({
      seed: [stackWith()],
    });

    expect(screen.getByText('Nothing here yet')).toBeTruthy();
  });
});
