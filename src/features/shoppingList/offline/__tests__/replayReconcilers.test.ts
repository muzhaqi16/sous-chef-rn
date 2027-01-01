/**
 * What a shopping replay moves when the server answers with another row.
 */

import { makeCache } from '#apollo/cache';
import { movedLineId } from '#features/shoppingList/utils/movedLineId';
import {
  reconcileMovedLinesReplay,
  reconcileShoppingAddReplay,
  reconcileShoppingCreateReplay,
} from '../replayReconcilers';

const merged = (id: string, version?: number) => ({
  didSucceed: true,
  item: { id, version },
});

describe('a replayed batch add', () => {
  const adoptionsOf = (items: unknown[], results: unknown[]) => {
    const adopt = jest.fn();
    reconcileShoppingAddReplay(
      makeCache(),
      { input: { shoppingListId: 'list-1', items } },
      {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results,
        },
      },
      adopt,
    );
    return adopt.mock.calls.map(([adoption]: unknown[]) => adoption);
  };

  it('moves the writes behind a merged line onto the row the server kept', () => {
    expect(adoptionsOf([{ id: 'minted' }], [merged('held', 4)])).toEqual([
      { mintedId: 'minted', survivingId: 'held', version: 4 },
    ]);
  });

  it('moves nothing for a line the server kept under its minted id', () => {
    expect(adoptionsOf([{ id: 'minted' }], [merged('minted')])).toEqual([]);
  });

  it('moves nothing for a refused line', () => {
    expect(
      adoptionsOf(
        [{ id: 'minted-a' }, { id: 'minted-b' }],
        [
          { didSucceed: false, item: null },
          { didSucceed: false, item: { id: 'held' } },
        ],
      ),
    ).toEqual([]);
  });

  it('pairs a line by the index the server echoes, not its position', () => {
    expect(
      adoptionsOf(
        [{ id: 'minted-a' }, { id: 'minted-b' }],
        [{ ...merged('held', 2), index: 1 }],
      ),
    ).toEqual([{ mintedId: 'minted-b', survivingId: 'held', version: 2 }]);
  });
});

describe('a replayed create made with lines', () => {
  it('moves the writes behind a merged line', () => {
    const adopt = jest.fn();

    reconcileShoppingCreateReplay(
      makeCache(),
      { input: { id: 'list-1', items: [{ id: 'minted' }] } },
      {
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          itemResults: [merged('held', 7)],
        },
      },
      adopt,
    );

    expect(adopt).toHaveBeenCalledWith({
      mintedId: 'minted',
      survivingId: 'held',
      version: 7,
    });
  });
});

describe('a replayed completion that moved what was not bought', () => {
  const moved = (lineId: string, id: string | null) => ({
    shoppingListItemId: lineId,
    didSucceed: id !== null,
    shoppingListItem: id === null ? null : { id, version: 3 },
  });

  it('moves the writes behind an item onto the line the other list had', () => {
    const adopt = jest.fn();
    reconcileMovedLinesReplay(
      makeCache(),
      { input: { id: 'list-1', moveUnboughtToShoppingListId: 'list-2' } },
      {
        completeShoppingList: {
          __typename: 'CompleteShoppingListPayload',
          movedLines: [
            moved('joined', 'held'),
            moved('made', movedLineId('list-2', 'made')),
            moved('refused', null),
          ],
        },
      },
      adopt,
    );

    expect(adopt.mock.calls).toEqual([
      [
        {
          mintedId: movedLineId('list-2', 'joined'),
          survivingId: 'held',
          version: 3,
        },
      ],
    ]);
  });
});
