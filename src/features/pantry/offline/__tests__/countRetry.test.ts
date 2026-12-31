import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import { seedDevice } from '#/test-utils/builders/seed';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { AdjustPantryItemQuantityDocument } from '#features/pantry/graphql/pantry.generated';
import { prepareReplay } from '#apollo/offlineQueue/prepareReplay';

const eggs = (fullPackages: number) => ({
  packages: {
    fullPackages,
    openPackage: { value: 0, unit: { id: 'unit-pc' } },
  },
});

/** Each count's document, and its input at a version of the stack. */
const COUNTS = [
  {
    from: 'a stock check',
    document: RecordPantryStockCheckDocument,
    inputAt: (version: number, counted: object) => ({
      pantryId: 'pantry-1',
      entries: [
        { pantryItemId: 'eggs', answer: 'SOME_LEFT', version, ...counted },
      ],
    }),
  },
  {
    from: 'the item itself',
    document: AdjustPantryItemQuantityDocument,
    inputAt: (version: number, counted: object) => ({
      id: 'eggs',
      reason: 'Counted',
      version,
      ...counted,
    }),
  },
];

const JOINING = { isCombined: true };
const DATED = { separate: { expiresOn: '2027-03-20' } };
const BOUGHT = { newStock: { today: '2026-11-25' } };

describe.each(COUNTS)(
  'a count from $from after another member’s change',
  ({ document, inputAt }) => {
    /** The count sent again, the stack holding `now` at version 7. */
    const resent = async (now: number, counted: object, overwrites = true) => {
      seedDevice(
        aPantry({
          id: 'pantry-1',
          items: [aPantryItem({ id: 'eggs', version: 7, quantity: now })],
        }),
      );
      const { input } = await prepareReplay(
        makeQueuedMutation({
          ...queuedMutationFor(document),
          overwrites,
          variables: { today: '2026-11-25', input: inputAt(5, counted) },
        }),
        { unitsRefreshed: false },
      );
      return input;
    };

    // The person was told the stack changed and chose to send their count anyway.
    it.each([
      ['of fewer than there are now', 12, eggs(3), eggs(3)],
      [
        'whose extra ones are recorded by now',
        5,
        { ...eggs(5), found: JOINING },
        eggs(5),
      ],
      [
        'of more than are left by now',
        2,
        eggs(3),
        { ...eggs(3), found: JOINING },
      ],
      [
        'whose extra ones have a date of their own',
        4,
        { ...eggs(5), found: DATED },
        { ...eggs(5), found: DATED },
      ],
      [
        'whose extra ones were just bought',
        4,
        { ...eggs(5), found: BOUGHT },
        { ...eggs(5), found: BOUGHT },
      ],
      [
        'of what is used up by now',
        0,
        { ...eggs(5), found: JOINING },
        { ...eggs(5), found: { separate: {} } },
      ],
    ])(
      'applies one %s to the stack as it stands',
      async (_count, now, counted, sent) => {
        expect(await resent(now, counted)).toEqual(inputAt(7, sent));
      },
    );

    it('replayed on its own, keeps the version the household saw', async () => {
      const counted = { ...eggs(5), found: JOINING };

      expect(await resent(12, counted, false)).toEqual(inputAt(5, counted));
    });
  },
);
