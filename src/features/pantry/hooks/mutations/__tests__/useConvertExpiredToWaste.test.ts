import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { holds, saidRecorded } from '#/test-utils/stockMessages';
import { addDaysToKey } from '#domain/dateKey';
import {
  usePantryItem,
  usePantryItemBatches,
} from '#entities/pantryItem/pantryItemData';
import {
  ConvertExpiredPantryItemToWasteDocument,
  CreatePantryItemUsageDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { todayKey } from '#utils/dateUtils';
import { useConvertExpiredToWaste } from '../useConvertExpiredToWaste';
import { useRecordPantryUsage } from '../useRecordPantryUsage';

const t = translateIn('pantry');

beforeEach(() => {
  jest.clearAllMocks();
});

const AS_SEEDED = { quantity: 4, heldQuantity: 4, condition: 'GOOD' };
const IN_NO_PACKAGE = aPantryItem({
  id: 'item-1',
  quantity: 4,
  condition: 'GOOD',
});

const YESTERDAY = addDaysToKey(todayKey(), -1);
const NEXT_WEEK = addDaysToKey(todayKey(), 7);

/** A stack marked expired, in packages: what each holds, and by when. */
const inPackages = (
  packages: Record<string, [quantity: number, expiresOn: string]>,
) =>
  aPantryItem({
    id: 'item-1',
    condition: 'EXPIRED',
    quantity: Object.values(packages).reduce((sum, [held]) => sum + held, 0),
    batches: Object.entries(packages).map(([id, [quantity, expiresOn]]) =>
      aPantryItemBatch({ id, quantity, expiresOn }),
    ),
  });

/** The stack as the device shows it, and the writes that change it. */
const convertOver = (
  server: EdgeServer,
  item: PantryItemSeed = IN_NO_PACKAGE,
) =>
  renderHookOnDevice(
    () => ({
      stack: usePantryItem('item-1'),
      packages: usePantryItemBatches('item-1'),
      write: useConvertExpiredToWaste(),
      ...useRecordPantryUsage(),
      ...usePantryRestock('pantry-1'),
    }),
    {
      seed: [aPantry({ id: 'pantry-1', items: [item] })],
      link: server.link,
    },
  );

type Phone = ReturnType<typeof convertOver>['result'];

/** A server out of reach: every write waits in the queue. */
const queued = () =>
  new EdgeServer()
    .answers(ConvertExpiredPantryItemToWasteDocument, {
      convertExpiredPantryItemToWaste: null,
    })
    .answers(CreatePantryItemUsageDocument, { createPantryItemUsage: null })
    .answers(RestockPantryItemDocument, { restockPantryItem: null });

const convert = (result: Phone) =>
  act(() => result.current.write.convertExpiredPantryItemToWaste('item-1'));

const statusOf = (result: Phone) =>
  Object.fromEntries(
    result.current.packages.map(({ id, status }) => [id, status]),
  );

/** The one request the convert sent, dated at the tap. */
const sentOnce = (server: EdgeServer) =>
  expect(server.requestsFor(ConvertExpiredPantryItemToWasteDocument)).toEqual([
    {
      input: {
        id: 'item-1',
        today: todayKey(),
      },
    },
  ]);

describe('useConvertExpiredToWaste', () => {
  it.each<{
    what: string;
    item: PantryItemSeed;
    left: object;
    packages: Record<string, string>;
    says: string;
  }>([
    {
      what: 'the whole of a stack held in no package',
      item: IN_NO_PACKAGE,
      left: { quantity: 0, heldQuantity: 0, condition: 'SPOILED' },
      packages: {},
      says: 'Item item-1: none left | Threw out what had expired · Now under Out of stock',
    },
    {
      what: 'the packages past their date, the rest good under their own',
      item: inPackages({
        old: [1, YESTERDAY],
        older: [2, YESTERDAY],
        fresh: [3, NEXT_WEEK],
      }),
      left: {
        quantity: 3,
        heldQuantity: 3,
        activeBatchCount: 1,
        expiresOn: NEXT_WEEK,
        condition: 'GOOD',
      },
      packages: { old: 'WASTED', older: 'WASTED', fresh: 'ACTIVE' },
      says: 'Item item-1: 3 pc | Threw out what had expired',
    },
    {
      what: 'every package once all are past their date',
      item: inPackages({ old: [1, YESTERDAY], older: [2, YESTERDAY] }),
      left: { heldQuantity: 0, activeBatchCount: 0, condition: 'SPOILED' },
      packages: { old: 'WASTED', older: 'WASTED' },
      says: 'Item item-1: none left | Threw out what had expired · Now under Out of stock',
    },
  ])(
    'throws out $what, and keeps it so while queued',
    async ({ item, left, packages, says }) => {
      const server = queued();
      const { result } = convertOver(server, item);

      await convert(result);

      expect(result.current.stack).toMatchObject(left);
      expect(statusOf(result)).toEqual(packages);
      sentOnce(server);
      expect(saidRecorded()).toEqual([says]);
    },
  );

  it.each<{
    after: string;
    before: (phone: Phone['current']) => Promise<unknown>;
    left: number;
  }>([
    {
      after: 'a use',
      before: phone =>
        phone.recordUsage({
          pantryItemId: 'item-1',
          quantity: 1,
          usageUnitId: 'unit-pc',
          usage: { purpose: 'GENERAL' },
          fallback: 'Not used',
        }),
      left: 2,
    },
    {
      after: 'a restock',
      before: phone =>
        phone.restock('item-1', {
          amount: { measured: { quantity: 4, unitId: 'unit-pc' } },
          present: 'none',
        }),
      left: 6,
    },
  ])(
    'throws out what is left of a package past its date, after $after that still waits',
    async ({ before, left }) => {
      const { result } = convertOver(
        queued(),
        inPackages({ old: [3, YESTERDAY], fresh: [2, NEXT_WEEK] }),
      );

      await act(() => before(result.current));
      await convert(result);

      expect(result.current.stack).toMatchObject({
        heldQuantity: left,
        expiresOn: NEXT_WEEK,
        condition: 'GOOD',
      });
      expect(statusOf(result)).toEqual({ old: 'WASTED', fresh: 'ACTIVE' });
    },
  );

  it('takes the stack the server recomputed once the convert applies', async () => {
    const server = new EdgeServer().answers(
      ConvertExpiredPantryItemToWasteDocument,
      {
        convertExpiredPantryItemToWaste: {
          __typename: 'ConvertExpiredPantryItemToWastePayload',
          pantryItem: {
            __typename: 'PantryItem',
            id: 'item-1',
            itemName: 'Item item-1',
            quantity: { value: 1 },
            ...holds(1, 'unit-pc'),
            condition: 'GOOD',
            activeBatchCount: 1,
          },
        },
      },
    );
    const { result } = convertOver(
      server,
      inPackages({ old: [1, YESTERDAY], fresh: [3, NEXT_WEEK] }),
    );

    await convert(result);

    expect(result.current.stack).toMatchObject({
      quantity: 1,
      heldQuantity: 1,
      condition: 'GOOD',
    });
  });

  it('puts the stack back and says so in its own words on a refusal', async () => {
    const server = new EdgeServer().answers(
      ConvertExpiredPantryItemToWasteDocument,
      {
        convertExpiredPantryItemToWaste: {
          __typename: 'NotFoundError',
          code: 'NOT_FOUND',
          message: 'Pantry item not found',
          resource: 'PantryItem',
          resourceId: 'item-1',
        },
      },
    );
    const { result } = convertOver(server);

    await convert(result);

    expect(result.current.stack).toMatchObject(AS_SEEDED);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('errors.notFoundTitle'),
      expect.stringContaining('could not be found'),
    );
  });
});
