import { act } from '@testing-library/react-native';
import { pantryTrackingExamples as examples } from '#/test-utils/fixtures/pantryTrackingFixtures';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
  type MockDataFor,
} from '#/test-utils/apolloMockProvider';
import { heldStack } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import {
  CreatePantryItemDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import {
  ErrorCode,
  TopLevelErrorCode,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { usePantryRestock } from '../usePantryRestock';
import { asAbbreviation } from '#/test-utils/fixtures/unitLabels';

const ROW_ID = 'pi-oats';

/** The stack as the feed read it: `held` of its unit, in one batch. */
function holdRow(held = 3, unitType: UnitType = UnitType.Count) {
  landListSeed([
    {
      __typename: 'PantryItem',
      id: ROW_ID,
      pantryId: 'p-1',
      quantity: held,
      heldQuantity: held,
      activeBatchCount: 1,
      unit: asAbbreviation({
        __typename: 'Unit',
        id: 'unit-bag',
        symbol: 'bag',
        type: unitType,
      }),
    },
  ]);
}

const readRow = () => heldStack(ROW_ID);

/** A queued local-first write: `queueLink` resolves with a null payload. */
const queuedRestock = () => {
  const data: MockDataFor<typeof RestockPantryItemDocument> = {
    restockPantryItem: null,
  };
  return recordMock(RestockPantryItemDocument, { data });
};

const refusedRestock = (
  code: ErrorCode = ErrorCode.ValidationFailed,
  field = 'amount',
) =>
  recordMock(RestockPantryItemDocument, {
    data: {
      restockPantryItem: {
        __typename: 'ValidationError',
        code,
        issues: field ? [{ path: field }] : [],
      },
    },
  });

describe('usePantryRestock', () => {
  holdListsInReplica();

  beforeEach(() => jest.clearAllMocks());

  it('moves the row at once for a measured amount, offline included', async () => {
    holdRow(3);
    const restock = queuedRestock();
    const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
      operationMocks: [restock.mock],
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.restock(ROW_ID, {
        amount: { measured: { quantity: 2 } },
        present: 'none',
      });
    });

    expect(outcome).toEqual({ status: 'restocked' });
    expect(readRow()).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
      activeBatchCount: 2,
    });
    const [fired] = restock.fired;
    expect(fired?.input).toMatchObject({
      id: ROW_ID,
      amount: { measured: { quantity: 2 } },
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      idempotencyKey: expect.any(String),
    });
  });

  it("lands the server's count, default expiry and version on the row once it answers", async () => {
    holdRow(3);
    const restock = recordMock(RestockPantryItemDocument, {
      data: {
        restockPantryItem: {
          __typename: 'RestockPantryItemPayload',
          pantryItemUsage: {
            pantryItem: {
              id: ROW_ID,
              quantity: 6,
              expiresOn: '2026-10-15',
              version: 5,
            },
          },
        },
      },
    });
    const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
      operationMocks: [restock.mock],
    });

    await act(async () => {
      await result.current.restock(ROW_ID, {
        amount: { measured: { quantity: 1 } },
        present: 'none',
      });
    });

    expect(readRow()).toMatchObject({
      quantity: 6,
      expiresOn: '2026-10-15',
      version: 5,
    });
  });

  it('leaves the amount to the server for packages', async () => {
    // Only a stack counted in its own unit is moved by a package count.
    holdRow(3, UnitType.Weight);
    const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
      operationMocks: [queuedRestock().mock],
    });

    await act(async () => {
      await result.current.restock(ROW_ID, {
        amount: { packages: { count: 1 } },
        present: 'none',
      });
    });

    expect(readRow()).toMatchObject({ quantity: 3, heldQuantity: 3 });
  });

  it('puts the amount and the batch count back when the restock is refused', async () => {
    holdRow(3);
    const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
      operationMocks: [refusedRestock().mock],
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.restock(ROW_ID, {
        amount: { measured: { quantity: 2 } },
        present: 'none',
      });
    });

    expect(outcome).toEqual({ status: 'rejected', sizeRefusal: null });
    expect(readRow()).toMatchObject({
      quantity: 3,
      heldQuantity: 3,
      activeBatchCount: 1,
    });
  });

  it('runs the handler the caller gave for a refusal code', async () => {
    const onUnitInvalid = jest.fn();
    const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
      operationMocks: [refusedRestock(ErrorCode.UnitInvalid).mock],
    });

    await act(async () => {
      await result.current.restock(ROW_ID, {
        amount: { measured: { quantity: 1, unitId: 'unit-slice' } },
        present: 'none',
        on: { [TopLevelErrorCode.UnitInvalid]: onUnitInvalid },
      });
    });

    expect(onUnitInvalid).toHaveBeenCalledTimes(1);
  });

  describe('a count bought with no unit', () => {
    const OATS = { source: { id: 'item-oats' }, name: 'Oats' };

    it('restocks a counted stack by the count, in its unit', async () => {
      // The row's unit (bag) is counted.
      holdRow(3);
      const restock = queuedRestock();
      const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
        operationMocks: [restock.mock],
      });

      await act(async () => {
        await result.current.restock(ROW_ID, {
          bought: { count: 1, item: OATS },
          present: 'none',
        });
      });

      expect(restock.fired[0]?.input).toMatchObject({
        amount: { measured: { quantity: 1, unitId: 'unit-bag' } },
      });
    });

    it('restocks the stack it names by packages nothing sizes, for the server to size', async () => {
      // An add would name no stack, and could land on another one.
      const create = recordMock(CreatePantryItemDocument, {
        data: {},
      });
      const restock = queuedRestock();
      const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
        operationMocks: [create.mock, restock.mock],
      });

      let outcome;
      await act(async () => {
        outcome = await result.current.restock(ROW_ID, {
          bought: { count: 2, item: OATS },
          present: 'none',
        });
      });

      expect(outcome).toEqual({ status: 'restocked' });
      expect(create.fired).toHaveLength(0);
      expect(restock.fired[0]?.input).toMatchObject({
        id: ROW_ID,
        amount: { packages: { count: 2 } },
      });
    });

    it('says when the server could not size the packages', async () => {
      const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
        operationMocks: [
          refusedRestock(ErrorCode.ValidationFailed, 'amount.packages.size')
            .mock,
        ],
      });

      let outcome;
      await act(async () => {
        outcome = await result.current.restock(ROW_ID, {
          bought: { count: 1, item: OATS },
          present: 'none',
        });
      });

      expect(outcome).toEqual({
        status: 'rejected',
        sizeRefusal: expect.stringContaining('how much one package'),
      });
    });

    it('adds a count in a unit the stack is not counted in', async () => {
      // The row's unit (bag) is counted; the buyer counted boxes.
      holdRow(3);
      const create = recordMock(CreatePantryItemDocument, {
        data: {},
      });
      const restock = queuedRestock();
      const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
        operationMocks: [create.mock, restock.mock],
      });

      await act(async () => {
        await result.current.restock(ROW_ID, {
          bought: { count: 1, unitId: 'unit-box', item: OATS },
          present: 'none',
        });
      });

      expect(restock.fired).toHaveLength(0);
      expect(create.fired[0]?.input).toMatchObject({
        amount: { packages: { count: 1, unitId: 'unit-box' } },
        forceAdd: true,
      });
    });

    it('restocks packages of a known size, which the API sizes', async () => {
      const size = { netWeight: 500, netWeightUnitId: 'unit-ml' };
      const restock = queuedRestock();
      const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
        operationMocks: [restock.mock],
      });

      await act(async () => {
        await result.current.restock(ROW_ID, {
          bought: { count: 1, packageSize: size, item: OATS },
          present: 'none',
        });
      });

      expect(restock.fired[0]?.input).toMatchObject({
        amount: { packages: { count: 1, size } },
      });
    });
    it('IN-02: restocks a six-pack as six cans of 250 mL, which the API holds as 1500 mL', async () => {
      const { packageSize } = examples['IN-02'];
      const restock = queuedRestock();
      const { result } = renderHookWithApollo(() => usePantryRestock('p-1'), {
        operationMocks: [restock.mock],
      });

      await act(async () => {
        await result.current.restock(ROW_ID, {
          bought: { count: 6, packageSize, item: OATS },
          present: 'none',
        });
      });

      expect(restock.fired[0]?.input).toMatchObject({
        amount: {
          packages: {
            count: 6,
            size: { netWeight: 250, netWeightUnitId: 'unit-ml' },
          },
        },
      });
    });
  });
});
