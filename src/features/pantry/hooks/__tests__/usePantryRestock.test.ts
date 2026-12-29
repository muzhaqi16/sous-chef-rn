import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { saidRecorded } from '#/test-utils/stockMessages';
import type { UnitType } from '#domain/measure';
import { usePantryItem } from '#entities/pantryItem/pantryItemData';
import {
  CreatePantryItemDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { addDaysToKey, fromDateKey } from '#domain/dateKey';
import { todayKey } from '#utils/dateUtils';
import { formatMonthDayYear } from '#utils/formatters/date';
import { usePantryRestock } from '../usePantryRestock';

const ROW_ID = 'pi-oats';
const OATS = { source: { id: 'item-oats' }, name: 'Oats' };

/**
 * The restock, beside the stack it names as the device shows it: three bags
 * in one batch, or none held when `held` is null.
 */
const restockOver = (
  server: EdgeServer,
  held: { type: UnitType; name?: string } | null = { type: 'COUNT' },
) =>
  renderHookOnDevice(
    () => ({ stack: usePantryItem(ROW_ID), write: usePantryRestock('p-1') }),
    {
      seed: [
        aPantry({
          id: 'p-1',
          items: held
            ? [
                aPantryItem({
                  id: ROW_ID,
                  name: held.name ?? 'Oats',
                  quantity: 3,
                  unit: { symbol: 'bag', type: held.type },
                  shelfLifeDays: 30,
                  batches: [aPantryItemBatch({ id: 'batch-1', quantity: 3 })],
                }),
              ]
            : [],
        }),
      ],
      link: server.link,
    },
  );

type Restock = ReturnType<typeof usePantryRestock>['restock'];

const restock = async (
  result: ReturnType<typeof restockOver>['result'],
  options: Parameters<Restock>[1],
) => {
  let outcome;
  await act(async () => {
    outcome = await result.current.write.restock(ROW_ID, options);
  });
  return outcome;
};

const queued = () =>
  new EdgeServer().answers(RestockPantryItemDocument, {
    restockPantryItem: null,
  });

const refused = (code: 'UNIT_INVALID' | 'VALIDATION_FAILED', path: string) =>
  new EdgeServer().answers(RestockPantryItemDocument, {
    restockPantryItem: {
      __typename: 'ValidationError',
      code,
      issues: [{ path }],
    },
  });

/** The one restock sent. */
const sentRestock = (server: EdgeServer) => {
  const sent = server.requestsFor(RestockPantryItemDocument);
  expect(sent).toHaveLength(1);
  return sent[0]?.input;
};

describe('usePantryRestock', () => {
  it('moves the stack at once for a measured amount, offline included', async () => {
    const server = queued();
    const { result } = restockOver(server);

    expect(
      await restock(result, {
        amount: { measured: { quantity: 2 } },
        present: 'none',
      }),
    ).toEqual({ status: 'restocked' });

    expect(result.current.stack).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
      activeBatchCount: 2,
    });
    expect(sentRestock(server)).toMatchObject({
      id: ROW_ID,
      stockAmount: { measured: { value: 2, unit: { id: 'unit-bag' } } },
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    const lasts = formatMonthDayYear(fromDateKey(addDaysToKey(todayKey(), 30)));
    expect(saidRecorded()).toEqual([
      `Oats: 5 bags | Bought 2 bags · Expires ${lasts} (estimate)`,
    ]);
  });

  it('says the amount after a name too long to say whole', async () => {
    const { result } = restockOver(queued(), {
      type: 'COUNT',
      name: 'Old Fashioned Whole Grain Rolled Oats, Family Size Resealable Bag',
    });

    await restock(result, {
      amount: { measured: { quantity: 2 } },
      present: 'none',
    });

    expect(saidRecorded().at(-1)).toMatch(
      /^Old Fashioned Whole Grain Rolled Oats…: 5 bags \|/,
    );
  });

  it("shows the server's count and default expiry once it answers", async () => {
    const server = new EdgeServer().answers(RestockPantryItemDocument, {
      restockPantryItem: {
        __typename: 'RestockPantryItemPayload',
        pantryItemUsage: {
          pantryItem: {
            id: ROW_ID,
            quantity: { value: 6 },
            expiresOn: '2026-10-15',
            version: 5,
          },
        },
      },
    });
    const { result } = restockOver(server);

    await restock(result, {
      amount: { measured: { quantity: 1 } },
      present: 'none',
    });

    expect(result.current.stack).toMatchObject({
      quantity: 6,
      expiresOn: '2026-10-15',
    });
  });

  // Only a stack counted in its own unit is moved by a package count.
  it('leaves the amount to the server for packages', async () => {
    const { result } = restockOver(queued(), { type: 'WEIGHT' });

    await restock(result, {
      amount: { packages: { count: 1 } },
      present: 'none',
    });

    expect(result.current.stack).toMatchObject({
      quantity: 3,
      heldQuantity: 3,
    });
  });

  it('puts the amount and the batch count back when the restock is refused', async () => {
    const { result } = restockOver(refused('VALIDATION_FAILED', 'quantity'));

    expect(
      await restock(result, {
        amount: { measured: { quantity: 2 } },
        present: 'none',
      }),
    ).toEqual({ status: 'rejected', sizeRefusal: null });

    expect(result.current.stack).toMatchObject({
      quantity: 3,
      heldQuantity: 3,
      activeBatchCount: 1,
    });
  });

  it('runs the handler the caller gave for a refusal code', async () => {
    const onUnitInvalid = jest.fn();
    const { result } = restockOver(refused('UNIT_INVALID', 'quantity'), null);

    await restock(result, {
      amount: { measured: { quantity: 1, unitId: 'unit-slice' } },
      present: 'none',
      on: { UNIT_INVALID: onUnitInvalid },
    });

    expect(onUnitInvalid).toHaveBeenCalledTimes(1);
  });

  describe('a count bought with no unit', () => {
    it('restocks a counted stack by the count, in its unit', async () => {
      const server = queued();
      const { result } = restockOver(server);

      await restock(result, {
        bought: { count: 1, item: OATS },
        present: 'none',
      });

      expect(sentRestock(server)).toMatchObject({
        stockAmount: { measured: { value: 1, unit: { id: 'unit-bag' } } },
      });
    });

    // An add would name no stack, and could land on another one.
    it('restocks the stack it names by packages nothing sizes, for the server to size', async () => {
      const server = queued();
      const { result } = restockOver(server, null);

      expect(
        await restock(result, {
          bought: { count: 2, item: OATS },
          present: 'none',
        }),
      ).toEqual({ status: 'restocked' });

      expect(server.requestsFor(CreatePantryItemDocument)).toEqual([]);
      expect(sentRestock(server)).toMatchObject({
        id: ROW_ID,
        stockAmount: { packages: { count: 2 } },
      });
    });

    it('says when the server could not size the packages', async () => {
      const { result } = restockOver(
        refused('VALIDATION_FAILED', 'stockAmount.packages.size'),
        null,
      );

      expect(
        await restock(result, {
          bought: { count: 1, item: OATS },
          present: 'none',
        }),
      ).toEqual({
        status: 'rejected',
        sizeRefusal: expect.stringContaining('how much one package'),
      });
    });

    it('adds a count in a unit the stack is not counted in', async () => {
      const server = queued().answers(CreatePantryItemDocument, {
        createPantryItem: null,
      });
      const { result } = restockOver(server);

      await restock(result, {
        bought: { count: 1, unitId: 'unit-box', item: OATS },
        present: 'none',
      });

      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
      const added = server.requestsFor(CreatePantryItemDocument);
      expect(added).toHaveLength(1);
      expect(added[0]?.input).toMatchObject({
        stockAmount: { packages: { count: 1, unit: { id: 'unit-box' } } },
        shouldForceAdd: true,
      });
    });

    it('restocks a six-pack as six cans of 250 mL, for the API to size', async () => {
      const server = queued();
      const size = { netWeight: 250, netWeightUnitId: 'unit-ml' };
      const { result } = restockOver(server, null);

      await restock(result, {
        bought: { count: 6, packageSize: size, item: OATS },
        present: 'none',
      });

      expect(sentRestock(server)).toMatchObject({
        stockAmount: {
          packages: {
            count: 6,
            size: { value: 250, unit: { id: 'unit-ml' } },
          },
        },
      });
    });
  });
});
