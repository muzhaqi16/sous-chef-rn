import { makeCache } from '#apollo/cache';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { retryStockCheckAsItStands } from '../replayPreparers';

/** Three eggs counted against version 5 of the stack. */
const COUNTED = {
  pantryItemId: 'eggs',
  answer: 'SOME_LEFT',
  version: 5,
  quantity: { value: 3, unit: { id: 'unit-pc' } },
};

const queued = (overwrites: boolean) =>
  makeQueuedMutation({
    ...queuedMutationFor(RecordPantryStockCheckDocument),
    overwrites,
    variables: {
      today: '2026-11-25',
      input: { pantryId: 'pantry-1', entries: [COUNTED] },
    },
  });

const context = {
  cache: makeCache(),
  unitsRefreshed: false,
  unitIdForSymbol: () => Promise.resolve(undefined),
};

/** Another member's change has moved the eggs on to version 7. */
beforeEach(() => {
  seedDevice(
    aPantry({
      id: 'pantry-1',
      items: [aPantryItem({ id: 'eggs', version: 7, quantity: 12 })],
    }),
  );
});

describe('a recount after another member’s change', () => {
  // The person was told the stack changed and chose to send their count anyway.
  it('applied as it stands, resends the count at the version the device holds', async () => {
    const variables = await retryStockCheckAsItStands(queued(true), context);

    expect(variables.input).toEqual({
      pantryId: 'pantry-1',
      entries: [{ ...COUNTED, version: 7 }],
    });
  });

  it('replayed on its own, keeps the version the household saw', async () => {
    const variables = await retryStockCheckAsItStands(queued(false), context);

    expect(variables.input).toEqual({
      pantryId: 'pantry-1',
      entries: [COUNTED],
    });
  });
});
