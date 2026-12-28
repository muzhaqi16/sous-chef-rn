import { makeCache } from '#apollo/cache';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { AdjustPantryItemQuantityDocument } from '#features/pantry/graphql/pantry.generated';
import { retryCountAsItStands } from '../replayPreparers';

/** Three eggs counted, wherever the count was made. */
const THREE = { quantity: { value: 3, unit: { id: 'unit-pc' } } };

/** Each count's document, and its input at a version of the stack. */
const COUNTS = [
  {
    from: 'a stock check',
    document: RecordPantryStockCheckDocument,
    inputAt: (version: number) => ({
      pantryId: 'pantry-1',
      entries: [
        { pantryItemId: 'eggs', answer: 'SOME_LEFT', version, ...THREE },
      ],
    }),
  },
  {
    from: 'the item itself',
    document: AdjustPantryItemQuantityDocument,
    inputAt: (version: number) => ({
      id: 'eggs',
      reason: 'Counted',
      version,
      ...THREE,
    }),
  },
];

const queued = (
  { document, inputAt }: (typeof COUNTS)[number],
  overwrites: boolean,
) =>
  makeQueuedMutation({
    ...queuedMutationFor(document),
    overwrites,
    variables: { today: '2026-11-25', input: inputAt(5) },
  });

const context = {
  cache: makeCache(),
  unitsRefreshed: false,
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

describe.each(COUNTS)(
  'a count from $from after another member’s change',
  count => {
    // The person was told the stack changed and chose to send their count anyway.
    it('applied as it stands, resends the count at the version the device holds', async () => {
      const variables = await retryCountAsItStands(
        queued(count, true),
        context,
      );

      expect(variables.input).toEqual(count.inputAt(7));
    });

    it('replayed on its own, keeps the version the household saw', async () => {
      const variables = await retryCountAsItStands(
        queued(count, false),
        context,
      );

      expect(variables.input).toEqual(count.inputAt(5));
    });
  },
);
