import { act } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aStore } from '#/test-utils/builders/store';
import { addDaysToKey } from '#domain/dateKey';
import {
  useOpenPantryItemBatch,
  usePantryItemDetail,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import {
  countOfPieces,
  type FoundStock,
  WITH_THE_REST,
} from '#entities/pantryItem/domain/stockCount';
import { useConvertExpiredToWaste } from '#features/pantry/hooks/mutations/useConvertExpiredToWaste';
import { useRecordPantryUsage } from '#features/pantry/hooks/mutations/useRecordPantryUsage';
import { useWastePantryItemBatch } from '#features/pantry/hooks/mutations/useWastePantryItemBatch';
import { usePantryBatchHistory } from '#features/pantry/hooks/usePantryBatchHistory';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import { todayKey } from '#utils/dateUtils';
import { useCountPantryItem, useUpdatePantryItem } from '../pantryData';
import { useRecordStockCheck, useStacksLeftToCheck } from '../stockCheckData';

/**
 * Without an account no server keeps a stack's packages, so the phone does:
 * every stock write changes them, and the stack shows what they add up to.
 */

const TODAY = todayKey();
const YESTERDAY = addDaysToKey(TODAY, -1);
const SOON = addDaysToKey(TODAY, 5);
const LATER = addDaysToKey(TODAY, 20);

const dollars = (amount: number) => ({ amount, currencyCode: 'USD' });

/** The stack under test, holding what its packages add up to. */
const eggs = (
  batches: PantryItemBatchSeed[],
  over: Partial<PantryItemSeed> = {},
): PantryItemSeed => {
  const quantity = batches.reduce(
    (sum, batch) => sum + (batch.quantity ?? 0),
    0,
  );
  return aPantryItem({
    id: 'eggs',
    name: 'Eggs',
    quantity,
    expiresOn:
      batches
        .flatMap(batch => batch.expiresOn ?? [])
        .sort()
        .at(0) ?? null,
    batches: batches.map((batch, index) =>
      aPantryItemBatch({ batchNumber: index + 1, ...batch }),
    ),
    ...over,
  });
};

const SIX_SOON = { id: 'six', quantity: 6, expiresOn: SOON };
const TWELVE_LATER = { id: 'twelve', quantity: 12, expiresOn: LATER };
/** A full bag of 500 g. */
const BAG = {
  quantity: 1,
  packageSize: { value: 500, unit: 'g', type: 'WEIGHT' as const },
  remaining: { value: 500, unit: 'g', type: 'WEIGHT' as const },
};

function onThePhone(...items: PantryItemSeed[]) {
  return renderHookOnDevice(
    () => ({
      ...usePantryIntake('p1'),
      ...usePantryRestock('p1'),
      ...useRecordPantryUsage(),
      ...useCountPantryItem(),
      ...useUpdatePantryItem(),
      ...useConvertExpiredToWaste(),
      ...useWastePantryItemBatch(),
      ...useOpenPantryItemBatch(),
      recordCheck: useRecordStockCheck(),
      toCheck: useStacksLeftToCheck(['eggs']),
      stacks: usePantryItemsIn('p1') ?? [],
      detail: usePantryItemDetail('eggs'),
      packages: usePantryBatchHistory('eggs').batches,
    }),
    {
      seed: [
        aDeviceProfile(),
        aPantry({ id: 'p1', items }),
        theKitchenUnits(),
        aStore({ id: 'store-1', name: 'Corner Shop' }),
      ],
      link: new EdgeServer().link,
      realLinks: true,
    },
  ).result;
}

type Phone = ReturnType<typeof onThePhone>;

const stackOn = (phone: Phone) =>
  phone.current.stacks.find(({ id }) => id === 'eggs');

/** The packages in use, in the order they are used: what each holds, and by when. */
const inUse = (phone: Phone) =>
  phone.current.packages
    .filter(({ status }) => status === 'ACTIVE')
    .map(({ quantity, expiresOn }) => [quantity, expiresOn]);

const add = (
  phone: Phone,
  name: string,
  {
    quantity,
    unitId = 'unit-pc',
    ...stack
  }: {
    quantity: number;
    unitId?: string;
    expiresOn?: string;
    purchase?: { costPerUnit: { amount: number; currencyCode: string } };
  },
) =>
  act(async () => {
    await phone.current.addItem(name, {
      item: { inline: { name } },
      amount: { measured: { quantity, unitId } },
      ...stack,
    });
  });

const use = (
  phone: Phone,
  quantity: number,
  { unitId = 'unit-pc', batchId }: { unitId?: string; batchId?: string } = {},
) =>
  act(async () => {
    await phone.current.recordUsage({
      pantryItemId: 'eggs',
      quantity,
      usageUnitId: unitId,
      usage: { purpose: 'GENERAL' },
      batchId,
      fallback: 'Not used',
    });
  });

describe('adding a food the pantry holds', () => {
  it('joins its stack, whatever its capitals and spacing, as a package of its own', async () => {
    const phone = onThePhone(eggs([SIX_SOON]));

    await add(phone, 'eggs ', { quantity: 12, expiresOn: LATER });

    expect(phone.current.stacks).toHaveLength(1);
    expect(stackOn(phone)).toMatchObject({
      name: 'Eggs',
      quantity: 18,
      expiresOn: SOON,
      activeBatchCount: 2,
    });
    expect(inUse(phone)).toEqual([
      [6, SOON],
      [12, LATER],
    ]);
  });

  it('joins it in a unit that converts, as the stack counts', async () => {
    const phone = onThePhone(eggs([SIX_SOON]));

    await add(phone, 'Eggs', { quantity: 1, unitId: 'unit-doz' });

    expect(stackOn(phone)).toMatchObject({ quantity: 18 });
  });

  it.each([
    ['another food whose name it starts', 'Eggs Benedict', 'unit-pc'],
    ['the same food in a unit that does not convert', 'Eggs', 'unit-g'],
  ])('starts a stack for %s', async (_, name, unitId) => {
    const phone = onThePhone(eggs([SIX_SOON]));

    await add(phone, name, { quantity: 2, unitId });

    expect(phone.current.stacks).toHaveLength(2);
    expect(stackOn(phone)).toMatchObject({ quantity: 6 });
  });
});

describe('restocking', () => {
  it('keeps the date, price, store and notes with the package they are of', async () => {
    const phone = onThePhone(
      eggs([{ ...SIX_SOON, costPerUnit: dollars(0.5) }]),
    );

    await act(async () => {
      await phone.current.restock('eggs', {
        amount: { measured: { quantity: 12, unitId: 'unit-pc' } },
        expiresOn: LATER,
        totalCost: dollars(3),
        storeId: 'store-1',
        notes: 'On offer',
        present: 'none',
      });
    });

    expect(stackOn(phone)).toMatchObject({ quantity: 18, expiresOn: SOON });
    expect(phone.current.packages).toMatchObject([
      { quantity: 6, expiresOn: SOON, unitPrice: { money: dollars(0.5) } },
      {
        batchNumber: 2,
        quantity: 12,
        expiresOn: LATER,
        unitPrice: { money: dollars(0.25), per: { quantity: 1 } },
        totalPrice: dollars(3),
        totalCost: dollars(3),
        store: { id: 'store-1', name: 'Corner Shop' },
        notes: 'On offer',
      },
    ]);
  });
});

describe('using a stack', () => {
  it('empties the package due first, then goes on to the next', async () => {
    const phone = onThePhone(eggs([TWELVE_LATER, SIX_SOON]));

    await use(phone, 8);

    expect(stackOn(phone)).toMatchObject({ quantity: 10, expiresOn: LATER });
    expect(phone.current.packages).toMatchObject([
      { id: 'twelve', quantity: 10, isOpened: false },
      { id: 'six', quantity: 0, status: 'DEPLETED', isOpened: false },
    ]);
  });

  const OPENED = { isOpened: true, openedAt: expect.any(String) };
  const SEALED = { isOpened: false, openedAt: null };

  /** Two and a half cans nobody set apart, opened on New Year's Day. */
  const STARTED = {
    quantity: 2.5,
    isOpened: true,
    openedAt: '2026-01-01T12:00:00.000Z',
  };

  it.each<[string, string, Partial<PantryItemBatchSeed>, number, object[]]>([
    [
      'leaves whole cans sealed',
      'pc',
      { quantity: 3 },
      1,
      [{ quantity: 2, ...SEALED }],
    ],
    [
      'opens the can it leaves part-used, the others sealed beside it',
      'pc',
      { quantity: 3, expiresOn: SOON, totalPrice: dollars(6) },
      1.5,
      [
        { id: 'only', quantity: 0.5, totalCost: dollars(1), ...OPENED },
        {
          batchNumber: 2,
          quantity: 1,
          expiresOn: SOON,
          totalPrice: dollars(6),
          totalCost: dollars(2),
          ...SEALED,
        },
      ],
    ],
    [
      'opens a food held by weight, whatever it takes',
      'g',
      { quantity: 500 },
      100,
      [{ quantity: 400, ...OPENED }],
    ],
    [
      'keeps what was opened open, and the day it was',
      'pc',
      STARTED,
      0.5,
      [{ quantity: 2, isOpened: true, openedAt: STARTED.openedAt }],
    ],
  ])('%s', async (_, unit, only, used, left) => {
    const phone = onThePhone(
      eggs([{ id: 'only', ...only }], { unit: { symbol: unit } }),
    );

    await use(phone, used, { unitId: `unit-${unit}` });

    expect(phone.current.packages).toMatchObject(left);
    expect(stackOn(phone)).toMatchObject({ activeBatchCount: left.length });
  });

  it('takes from an opened package, though another is due sooner', async () => {
    const phone = onThePhone(
      eggs([
        SIX_SOON,
        { ...TWELVE_LATER, isOpened: true, openedAt: `${YESTERDAY}T09:00:00Z` },
      ]),
    );

    await use(phone, 2);

    expect(inUse(phone)).toEqual([
      [10, LATER],
      [6, SOON],
    ]);
  });

  it('takes from the package the person names alone', async () => {
    const phone = onThePhone(eggs([SIX_SOON, TWELVE_LATER]));

    await use(phone, 2, { batchId: 'twelve' });

    expect(phone.current.packages).toMatchObject([
      { id: 'six', quantity: 6 },
      { id: 'twelve', quantity: 10 },
    ]);
  });

  it('takes weight from inside bags at the size of each', async () => {
    const phone = onThePhone(
      eggs(
        [
          { id: 'half', ...BAG, expiresOn: SOON },
          {
            id: 'kilo',
            ...BAG,
            packageSize: { ...BAG.packageSize, value: 1000 },
            remaining: { ...BAG.remaining, value: 1000 },
            costPerUnit: dollars(4),
          },
        ],
        {
          unit: { symbol: 'bag' },
          packageSize: BAG.packageSize,
          remaining: { ...BAG.remaining, value: 1500 },
        },
      ),
    );

    await use(phone, 0.75, { unitId: 'unit-kg' });

    expect(stackOn(phone)).toMatchObject({
      quantity: 1,
      heldQuantity: 0.75,
      remaining: { value: 750 },
    });
    // Worth what is left in the bag, shared over the one bag held.
    expect(phone.current.detail).toMatchObject({
      totalCost: dollars(3),
      costPerUnit: dollars(3),
    });
  });

  it('puts stock held with no package in one first', async () => {
    const phone = onThePhone(eggs([], { quantity: 6, expiresOn: SOON }));

    await use(phone, 2);

    expect(stackOn(phone)).toMatchObject({ quantity: 4, expiresOn: SOON });
    expect(inUse(phone)).toEqual([[4, SOON]]);
  });
});

describe('recounting a stack', () => {
  type Recount = (
    phone: Phone,
    counted: number,
    found?: FoundStock,
  ) => Promise<unknown>;
  const adjust: Recount = (phone, counted, found = WITH_THE_REST) =>
    phone.current.countStock('eggs', {
      count: { packages: countOfPieces(counted) },
      found,
    });
  const RECOUNTS: [string, Recount][] = [
    ['an adjustment', adjust],
    [
      'a stock check',
      (phone, counted, found = WITH_THE_REST) => {
        const [stack] = phone.current.toCheck;
        return phone.current.recordCheck('p1', [
          {
            id: 'eggs',
            name: 'Eggs',
            seen: stack!.seen,
            stillGood: null,
            choice: {
              answer: 'SOME_LEFT',
              counted: {
                count: { packages: countOfPieces(counted) },
                found,
                bought: null,
              },
            },
          },
        ]);
      },
    ],
  ];

  it.each(
    RECOUNTS.flatMap(([where, recount]) => [
      { where, recount, answered: 'under the date of the rest', dated: null },
      { where, recount, answered: 'under the date given', dated: LATER },
    ]),
  )(
    'puts what $where finds in a package $answered',
    async ({ recount, dated }) => {
      const phone = onThePhone(
        eggs([{ ...SIX_SOON, costPerUnit: dollars(0.5) }]),
      );

      await act(async () => {
        await recount(phone, 8, { from: 'here', expiresOn: dated });
      });

      expect(stackOn(phone)).toMatchObject({ quantity: 8, expiresOn: SOON });
      expect(inUse(phone)).toEqual([
        [6, SOON],
        [2, dated ?? SOON],
      ]);
      // Worth what the rest is, so a miscount and its correction cancel out,
      // with nothing paid for it.
      expect(phone.current.packages[1]).toMatchObject({
        unitPrice: { money: dollars(0.5) },
        totalPrice: null,
        totalCost: dollars(1),
      });
    },
  );

  it.each(
    RECOUNTS.flatMap(([where, recount]) => [
      { where, recount, counted: 8, left: 2, worth: 4 },
      // They come whole, so the open one is of those, and half of it is gone.
      { where, recount, counted: 7.5, left: 1.5, worth: 3 },
    ]),
  )(
    'puts what $where finds just bought in a purchase of its own, $left of 2 left',
    async ({ recount, counted, left, worth }) => {
      const phone = onThePhone(eggs([SIX_SOON]));

      await act(async () => {
        await recount(phone, counted, { from: 'bought', paid: dollars(4) });
      });

      expect(stackOn(phone)).toMatchObject({
        quantity: counted,
        expiresOn: SOON,
      });
      expect(phone.current.packages).toHaveLength(2);
      expect(phone.current.packages).toContainEqual(
        expect.objectContaining({
          quantity: left,
          expiresOn: null,
          isOpened: left < 2,
          unitPrice: expect.objectContaining({ money: dollars(2) }),
          totalPrice: dollars(4),
          totalCost: dollars(worth),
        }),
      );
    },
  );

  it.each<[string, number, number, object[]]>([
    [
      'reads one a use left part-used as sealed again once it is full',
      0.5,
      1,
      [{ id: 'only', quantity: 1, expiresOn: LATER, isOpened: false }],
    ],
    [
      'keeps more of an open one apart, under the date it had sealed',
      0,
      2,
      [
        { id: 'only', quantity: 1, expiresOn: SOON, isOpened: true },
        { quantity: 1, expiresOn: LATER, isOpened: false },
      ],
    ],
  ])('%s', async (_, used, counted, left) => {
    const phone = onThePhone(
      eggs(
        [
          {
            id: 'only',
            quantity: 1,
            expiresOn: LATER,
            createdAt: new Date().toISOString(),
          },
        ],
        {
          unit: { symbol: 'bag' },
          shelfLifeDays: 20,
          shelfLifeOpenedDays: 5,
        },
      ),
    );
    await act(async () => {
      if (used === 0) await phone.current.openBatch('only');
    });
    if (used > 0) await use(phone, used, { unitId: 'unit-bag' });
    expect(inUse(phone)).toEqual([[1 - used, SOON]]);

    await act(async () => {
      await adjust(phone, counted);
    });

    expect(phone.current.packages).toMatchObject(left);
  });

  it('gives what it finds in an empty stack no date', async () => {
    const phone = onThePhone(eggs([]));

    await act(async () => {
      await adjust(phone, 2);
    });

    expect(stackOn(phone)).toMatchObject({ quantity: 2, expiresOn: null });
    expect(inUse(phone)).toEqual([[2, null]]);
  });

  it('prices weight found inside packages by weight', async () => {
    const phone = onThePhone(
      eggs([{ id: 'open', ...BAG, costPerUnit: dollars(2) }], {
        unit: { symbol: 'bag' },
        packageSize: BAG.packageSize,
        remaining: BAG.remaining,
      }),
    );
    await use(phone, 0.25, { unitId: 'unit-kg' });

    await act(async () => {
      await phone.current.countStock('eggs', {
        count: {
          packages: {
            full: 1,
            part: 0.5,
            open: { value: 250, of: 'contents' },
          },
        },
        found: WITH_THE_REST,
      });
    });

    expect(stackOn(phone)).toMatchObject({
      heldQuantity: 1.5,
      remaining: { value: 750 },
    });
    expect(phone.current.detail?.totalCost).toEqual(dollars(3));
  });

  it.each(RECOUNTS)(
    'takes what %s does not find as a use does, opening only one left part-used',
    async (_, recount) => {
      const phone = onThePhone(eggs([SIX_SOON, TWELVE_LATER]));

      await act(async () => {
        await recount(phone, 10);
      });

      expect(stackOn(phone)).toMatchObject({ quantity: 10, expiresOn: LATER });
      expect(phone.current.packages[0]).toMatchObject({
        id: 'twelve',
        quantity: 10,
        isOpened: false,
      });

      await act(async () => {
        await recount(phone, 9.5);
      });

      // Nobody said which day it was opened.
      expect(phone.current.packages[0]).toMatchObject({
        id: 'twelve',
        quantity: 9.5,
        isOpened: true,
        openedAt: null,
      });
    },
  );
});

describe('one package of a stack', () => {
  it('is used first once opened', async () => {
    const phone = onThePhone(eggs([SIX_SOON, TWELVE_LATER]));

    await act(async () => {
      await phone.current.openBatch('twelve');
    });

    expect(phone.current.packages.map(({ id }) => id)).toEqual([
      'twelve',
      'six',
    ]);
  });

  it('is thrown out alone, leaving the rest under their own date', async () => {
    const phone = onThePhone(eggs([SIX_SOON, TWELVE_LATER]));

    await act(async () => {
      await phone.current.wasteBatch(
        { id: 'six', pantryItemId: 'eggs', quantity: 6 },
        {
          wasteReason: 'SPOILED',
          isComposted: false,
          isRecycled: false,
          notes: '',
        },
      );
    });

    expect(stackOn(phone)).toMatchObject({ quantity: 12, expiresOn: LATER });
    expect(phone.current.packages[1]).toMatchObject({
      id: 'six',
      status: 'WASTED',
      quantity: 0,
    });
  });
});

describe('discarding what has expired', () => {
  const discard = (phone: Phone) =>
    act(async () => {
      await phone.current.convertExpiredPantryItemToWaste('eggs');
    });

  it('takes the packages past their date, and leaves the rest good', async () => {
    const phone = onThePhone(
      eggs(
        [
          {
            id: 'old',
            quantity: 1,
            expiresOn: YESTERDAY,
            wasPastDateWhenFrozen: true,
          },
          {
            id: 'guess',
            quantity: 1,
            expiresOn: YESTERDAY,
            expiryKind: 'PERISHABLE_ESTIMATE',
          },
          { id: 'today', quantity: 1, expiresOn: TODAY },
          { id: 'fresh', quantity: 2, expiresOn: SOON },
        ],
        { condition: 'EXPIRED', wasPastDateWhenFrozen: true },
      ),
    );

    await discard(phone);

    // A guess goes on its day of grace too.
    expect(stackOn(phone)).toMatchObject({
      quantity: 3,
      expiresOn: TODAY,
      condition: 'GOOD',
      wasPastDateWhenFrozen: false,
    });
    expect(inUse(phone)).toEqual([
      [1, TODAY],
      [2, SOON],
    ]);
  });

  it.each<[string, PantryItemSeed, object]>([
    [
      'leaves what is in date of a stack marked expired',
      eggs([SIX_SOON], { condition: 'EXPIRED' }),
      { quantity: 6, condition: 'EXPIRED' },
    ],
    [
      'takes the whole of a stack marked expired and held in no package',
      eggs([], { quantity: 6, condition: 'EXPIRED' }),
      { quantity: 0, condition: 'SPOILED' },
    ],
  ])('%s', async (_, stack, left) => {
    const phone = onThePhone(stack);

    await discard(phone);

    expect(stackOn(phone)).toMatchObject(left);
  });

  it('is good again once restocked', async () => {
    const phone = onThePhone(
      eggs([{ id: 'old', quantity: 1, expiresOn: YESTERDAY }]),
    );
    await discard(phone);

    await add(phone, 'Eggs', { quantity: 6, expiresOn: SOON });

    expect(stackOn(phone)).toMatchObject({
      quantity: 6,
      expiresOn: SOON,
      condition: 'GOOD',
    });
  });
});

describe('changing how a stack is packed', () => {
  it('weighs its packages once a size is given, and unweighs them once cleared', async () => {
    const phone = onThePhone(
      eggs(
        [
          { id: 'one', quantity: 1 },
          { id: 'two', quantity: 2 },
        ],
        {
          unit: { symbol: 'bag' },
        },
      ),
    );

    await act(async () => {
      await phone.current.updatePantryItem('eggs', {
        netWeight: 500,
        netWeightUnitId: 'unit-g',
      });
    });
    expect(stackOn(phone)).toMatchObject({ remaining: { value: 1500 } });
    expect(phone.current.packages).toMatchObject([
      { netWeight: 500, remainingNetWeight: 500 },
      { netWeight: 500, remainingNetWeight: 1000 },
    ]);

    await act(async () => {
      await phone.current.updatePantryItem('eggs', { netWeight: null });
    });
    expect(stackOn(phone)).toMatchObject({ quantity: 3, remaining: null });
    expect(phone.current.packages).toMatchObject([
      { quantity: 1, netWeight: null },
      { quantity: 2, netWeight: null },
    ]);
  });
});
