import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
  type UnitSeed,
} from '#/test-utils/builders/pantry';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { saidRecorded } from '#/test-utils/stockMessages';
import type {
  PantryItem,
  PantryItemBatch,
} from '#entities/pantryItem/domain/pantryItem';
import {
  usePantryItem,
  usePantryItemBatches,
} from '#entities/pantryItem/pantryItemData';
import {
  CreatePantryItemUsageDocument,
  RestockPantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import type { StatedUse } from '#features/pantry/types';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { translateIn } from '#i18n';
import { changeLanguage } from '#i18n/config';
import { usePantryItemActions } from '../usePantryItemActions';

const t = translateIn('pantry');

const EACH = 'unit-ea';

/** Five of a stack, counted each. */
const fiveOf = (id: string) =>
  aPantryItem({ id, quantity: 5, unit: { symbol: 'ea' } });

interface Shown {
  actions: ReturnType<typeof usePantryItemActions>;
  /** The stack as the device shows it, its pending writes included. */
  stack: PantryItem | null;
  /** What it was bought in, as the device shows it. */
  purchases: readonly PantryItemBatch[];
}
type Hook = { current: Shown };

/** The actions over pantry p-1 holding `items`, and the stack `shown`. */
function renderActions(
  server = new EdgeServer(),
  {
    items = [fiveOf('item-1'), fiveOf('item-2')],
    shown = 'item-1',
    beside = [],
    realLinks = false,
  }: {
    items?: PantryItemSeed[];
    shown?: string;
    /** What the device holds besides the pantry. */
    beside?: readonly Seed[];
    /** The app's own links, which keep a write on a phone without an account. */
    realLinks?: boolean;
  } = {},
) {
  const options = {
    pantryId: 'p-1',
    removeItem: jest.fn(() => Promise.resolve(true)),
    navigateTo: { pantryItem: jest.fn() },
  };
  const { result } = renderHookOnDevice(
    (): Shown => ({
      actions: usePantryItemActions(options),
      stack: usePantryItem(shown),
      purchases: usePantryItemBatches(shown),
    }),
    {
      seed: [aPantry({ id: 'p-1', items }), ...beside],
      link: server.link,
      realLinks,
    },
  );
  return { result, server, options };
}

const USED = {
  createPantryItemUsage: {
    __typename: 'CreatePantryItemUsagePayload',
    pantryItemUsage: { id: 'usage-1', pantryItem: { id: 'item-1' } },
  },
} as const;

/** What the offline queue answers: the payload field null, and no error. */
const QUEUED = { createPantryItemUsage: null } as const;

const using = (answer: typeof USED | typeof QUEUED = USED) =>
  new EdgeServer().answers(CreatePantryItemUsageDocument, answer);

const usingFails = (message: string) =>
  new EdgeServer().fails(CreatePantryItemUsageDocument, new Error(message));

/** Two of the stack, used for nothing in particular. */
const USE_TWO: StatedUse = {
  quantity: 2,
  all: false,
  purpose: 'GENERAL',
  notes: '',
  usageUnitId: undefined,
};

/** Opens the consume modal on the item and confirms it. */
async function consume(
  result: Hook,
  {
    quantity = 1,
    purpose = 'COOKING',
    unitId,
    itemId = 'item-1',
  }: {
    quantity?: number;
    purpose?: StatedUse['purpose'];
    unitId?: string;
    itemId?: string;
  } = {},
) {
  act(() => {
    result.current.actions.jobs.handleConsumeItem(itemId);
  });
  await act(async () => {
    await result.current.actions.jobs.handleConfirmConsume({
      quantity,
      all: false,
      purpose,
      notes: '',
      usageUnitId: unitId,
    });
  });
}

/** Opens the waste modal on the item and confirms it. */
async function waste(
  result: Hook,
  { unitId, itemId = 'item-1' }: { unitId?: string; itemId?: string } = {},
) {
  act(() => {
    result.current.actions.jobs.handleWasteItem(itemId);
  });
  await act(async () => {
    await result.current.actions.jobs.handleConfirmWaste({
      quantity: 1,
      all: false,
      wasteReason: 'EXPIRED',
      isComposted: false,
      isRecycled: false,
      notes: '',
      usageUnitId: unitId,
    });
  });
}

/** A restock saved with nothing but its amount. */
const STATED = {
  contents: null,
  totalPaid: null,
  storeId: undefined,
  expiresOn: null,
  notes: '',
};

/** Opens the restock modal on the item and confirms `quantity` of it. */
async function restock(result: Hook, quantity = 1, unitId?: string) {
  act(() => {
    result.current.actions.jobs.handleRestockItem('item-1');
  });
  await act(async () => {
    await result.current.actions.jobs.handleConfirmRestock({
      ...STATED,
      quantity,
      unitId,
    });
  });
}

/** `quantity` of flour in `symbol`, on a phone used without an account. */
const flourWithoutAnAccount = (quantity: number, symbol: string) => ({
  items: [
    aPantryItem({ id: 'item-1', quantity, unit: { symbol, type: 'WEIGHT' } }),
  ],
  beside: [theKitchenUnits(), aDeviceProfile()],
  realLinks: true,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('opening a modal', () => {
  it('starts with every modal closed', () => {
    const { result } = renderActions();

    for (const modal of [
      result.current.actions.jobs.consumeModal,
      result.current.actions.jobs.wasteModal,
      result.current.actions.jobs.restockModal,
    ]) {
      expect(modal).toMatchObject({ visible: false, itemId: null });
    }
  });

  it.each([
    ['handleConsumeItem', 'consumeModal'],
    ['handleWasteItem', 'wasteModal'],
    ['handleRestockItem', 'restockModal'],
  ] as const)(
    '%s opens %s on a held item, and not on an unknown one',
    (open, modal) => {
      const { result } = renderActions();

      act(() => {
        result.current.actions.jobs[open]('unknown');
      });
      expect(result.current.actions.jobs[modal].visible).toBe(false);

      act(() => {
        result.current.actions.jobs[open]('item-2');
      });
      expect(result.current.actions.jobs[modal]).toMatchObject({
        visible: true,
        itemId: 'item-2',
      });
    },
  );

  it('opens the restock form with no reason by default', () => {
    const { result } = renderActions();

    act(() => {
      result.current.actions.jobs.handleRestockItem('item-1');
    });

    expect(result.current.actions.jobs.restockModal.reason).toBeUndefined();
  });

  it('keeps one modal open at a time, and closes it', () => {
    const { result } = renderActions();

    act(() => {
      result.current.actions.jobs.handleConsumeItem('item-1');
    });
    act(() => {
      result.current.actions.jobs.handleWasteItem('item-2');
    });
    expect(result.current.actions.jobs.consumeModal.visible).toBe(false);
    expect(result.current.actions.jobs.wasteModal.visible).toBe(true);

    act(() => {
      result.current.actions.jobs.wasteModal.close();
    });
    expect(result.current.actions.jobs.wasteModal.visible).toBe(false);
  });

  describe('asking for the restock amount', () => {
    const REASON = "We don't know how much one package of this holds.";

    it('opens the restock modal with the reason it asks', () => {
      const { result } = renderActions();

      let opened;
      act(() => {
        opened = result.current.actions.jobs.openRestockAsking(
          'item-1',
          REASON,
        );
      });

      expect(opened).toBe(true);
      expect(result.current.actions.jobs.restockModal).toMatchObject({
        visible: true,
        itemId: 'item-1',
        reason: REASON,
      });
    });

    it('says it could not for an item the device does not hold', () => {
      const { result } = renderActions();

      let opened;
      act(() => {
        opened = result.current.actions.jobs.openRestockAsking(
          'item-unknown',
          REASON,
        );
      });

      expect(opened).toBe(false);
      expect(result.current.actions.jobs.restockModal.visible).toBe(false);
    });
  });
});

describe('editing and deleting', () => {
  it('opens the item to edit it', () => {
    const { result, options } = renderActions();

    act(() => {
      result.current.actions.handleEditItem('item-1');
    });

    expect(options.navigateTo.pantryItem).toHaveBeenCalledWith({
      itemId: 'item-1',
    });
  });

  it('removes the item and records it', async () => {
    const { result, options } = renderActions();

    await act(async () => {
      await result.current.actions.handleDeleteItem('item-1');
    });

    expect(options.removeItem).toHaveBeenCalledWith('item-1');
    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'delete_pantry_item_success',
      { item_id: 'item-1' },
    );
  });

  it('reports a delete that fails, and says and records none that was refused', async () => {
    const { result, options } = renderActions(undefined, {
      items: [{ ...fiveOf('item-1'), quantity: 0 }],
    });
    options.removeItem
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error('gone'));

    await act(async () => {
      await result.current.actions.handleDeleteItem('item-1');
      await result.current.actions.handleDeleteItem('item-1');
    });

    expect(saidRecorded()).toEqual([]);

    expect(Telemetry.trackError).toHaveBeenCalledWith(
      'gone',
      expect.anything(),
    );
    expect(Telemetry.trackEvent).not.toHaveBeenCalled();
  });
});

describe('using some', () => {
  it('returns applied versus queued settlement and suppresses repeated confirmation', async () => {
    const { result, server } = renderActions(using());
    act(() => result.current.actions.jobs.handleConsumeItem('item-1'));
    await act(async () => {
      const first = result.current.actions.jobs.handleConfirmConsume(USE_TWO);
      const repeated =
        result.current.actions.jobs.handleConfirmConsume(USE_TWO);
      expect(await repeated).toBeUndefined();
      expect(await first).toBe('applied');
    });
    expect(server.requestsFor(CreatePantryItemUsageDocument)).toHaveLength(1);
  });

  it('returns queued without claiming the server applied the use', async () => {
    const { result } = renderActions(using(QUEUED));
    act(() => result.current.actions.jobs.handleConsumeItem('item-1'));
    await act(async () => {
      expect(
        await result.current.actions.jobs.handleConfirmConsume(USE_TWO),
      ).toBe('queued');
    });
  });

  it('sends the use of a sheet opened again before the last one is answered', async () => {
    const { result, server } = renderActions(using());
    act(() => result.current.actions.jobs.handleConsumeItem('item-1'));
    let answered: Promise<unknown> = Promise.resolve();
    act(() => {
      answered = result.current.actions.jobs.handleConfirmConsume(USE_TWO);
    });

    await consume(result, { quantity: 2 });
    await act(async () => {
      await answered;
    });

    expect(server.requestsFor(CreatePantryItemUsageDocument)).toHaveLength(2);
  });

  it('states a use picked in no unit in the unit the stack is counted in', async () => {
    const { result, server } = renderActions(using());

    await consume(result, { quantity: 2 });

    expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
      {
        input: expect.objectContaining({
          pantryItemId: 'item-1',
          usageAmount: { measured: { value: 2, unit: { id: EACH } } },
        }),
      },
    ]);
  });

  it('states a use in the unit picked', async () => {
    const { result, server } = renderActions(using());

    await consume(result, { quantity: 2, unitId: 'unit-doz' });

    expect(server.requestsFor(CreatePantryItemUsageDocument)).toEqual([
      {
        input: expect.objectContaining({
          usageAmount: { measured: { value: 2, unit: { id: 'unit-doz' } } },
        }),
      },
    ]);
  });

  it('does nothing when no modal is open', async () => {
    const { result, server } = renderActions(using());

    await act(async () => {
      await result.current.actions.jobs.handleConfirmConsume(USE_TWO);
    });

    expect(server.received).toEqual([]);
  });

  it('puts the amount back and says so when the write fails', async () => {
    const { result } = renderActions(usingFails('network down'));

    await consume(result, { quantity: 2 });

    expect(result.current.stack).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
    });
    expect(result.current.actions.jobs.consumeModal.visible).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      expect.any(String),
    );
    expect(Telemetry.trackError).toHaveBeenCalledWith(
      'network down',
      expect.anything(),
    );
  });

  it('keeps a queued use, closes the modal and says what was used', async () => {
    const { result } = renderActions(using(QUEUED));

    await consume(result, { quantity: 2 });

    expect(result.current.stack).toMatchObject({
      quantity: 3,
      heldQuantity: 3,
      // The amount as shown moves with it, in the unit the stack counts in.
      displayAmount: { quantity: 3, unitId: EACH },
    });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(saidRecorded()).toEqual(['Item item-1: 3 ea | Cooked 2 ea']);
    expect(result.current.actions.jobs.consumeModal.visible).toBe(false);
  });

  it.each([
    {
      write: 'a use remembers it',
      record: (result: Hook) =>
        consume(result, { purpose: 'GENERAL', unitId: EACH }),
      remembered: EACH,
    },
    {
      write: 'waste does not',
      record: (result: Hook) => waste(result, { unitId: EACH }),
      remembered: null,
    },
  ])(
    'the unit a write is stated in: $write',
    async ({ record, remembered }) => {
      const { result } = renderActions(using(QUEUED));

      await record(result);

      expect(result.current.stack?.consumeUnitId).toBe(remembered);
    },
  );

  // USE-05 offline: the device has no route from ounces to the stack's unit,
  // so the use waits for the server's conversion; a provable use never does.
  it('holds a queued use in a unit it cannot convert, and still moves a provable one', async () => {
    const { result } = renderActions(using(QUEUED));

    await consume(result, { quantity: 4, unitId: 'unit-oz' });
    expect(result.current.stack).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
    });

    await consume(result, { quantity: 2 });
    expect(result.current.stack).toMatchObject({
      quantity: 3,
      heldQuantity: 3,
    });
  });

  it('draws portions stated in a unit that does not convert to the stack', async () => {
    const soup = aPantryItem({
      id: 'item-1',
      quantity: 2,
      unit: { symbol: 'can' },
      portionUnit: 'serving',
      portionsPerTrackingUnit: 9,
      remainingPortions: 18,
      fullPackages: 1,
      batches: [aPantryItemBatch({ id: 'b-1', quantity: 2 })],
    });
    const { result } = renderActions(using(QUEUED), { items: [soup] });

    await consume(result, { quantity: 2, unitId: 'unit-serving' });

    // 18 - 2 = 16 servings; one batch of 9-serving cans holds 16 / 9 of a can,
    // an exact fraction as the server keeps it for a portion-counted stack.
    expect(result.current.stack).toMatchObject({
      quantity: expect.closeTo(16 / 9, 6),
      heldQuantity: expect.closeTo(16 / 9, 6),
      remainingPortions: 16,
    });
  });
});

const FLOZ: UnitSeed = { symbol: 'floz', type: 'VOLUME' };
const ML: UnitSeed = { symbol: 'ml', type: 'VOLUME' };
const OZ: UnitSeed = { symbol: 'oz', type: 'WEIGHT' };

/**
 * A stack of `count` packages of `size`, counted by the package, held inside
 * in `inside`, across `batches` batches.
 */
const packages = (count: number, size: number, inside: UnitSeed, batches = 1) =>
  aPantryItem({
    id: 'item-1',
    quantity: count,
    unit: { symbol: 'pack' },
    netWeight: size,
    remainingNetWeight: count * size,
    netWeightUnit: inside,
    fullPackages: count,
    batches: Array.from({ length: batches }, (_, index) =>
      aPantryItemBatch({ id: `b-${index + 1}`, quantity: count / batches }),
    ),
  });

describe('using what a package holds', () => {
  it('USE-02 moves every figure of a one-batch carton before the answer', async () => {
    const { result } = renderActions(using(QUEUED), {
      items: [packages(1, 64, FLOZ)],
    });

    await consume(result, { quantity: 8, unitId: 'unit-floz' });

    // 64 - 8 = 56 fl oz; 56 / 64 = 0.875 carton; one carton, none unopened.
    expect(result.current.stack).toMatchObject({
      remainingNetWeight: 56,
      heldQuantity: 0.875,
      quantity: 1,
      fullPackages: 0,
      amountLeft: { value: 56, unitId: 'unit-floz' },
    });
  });

  it('USE-03 takes one can of a six-can pack and its contents with it', async () => {
    const { result } = renderActions(using(QUEUED), {
      items: [packages(6, 250, ML)],
    });

    await consume(result, { quantity: 1 });

    // 6 - 1 = 5 cans; 5 x 250 = 1250 mL, neither size applied twice.
    expect(result.current.stack).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
      remainingNetWeight: 1250,
      fullPackages: 5,
    });
  });

  it('USE-04 moves every figure across two packs alike before the answer, which agrees', async () => {
    const server = new EdgeServer()
      .answers(CreatePantryItemUsageDocument, {
        createPantryItemUsage: {
          __typename: 'CreatePantryItemUsagePayload',
          pantryItemUsage: {
            id: 'usage-1',
            pantryItem: {
              id: 'item-1',
              quantity: { value: 2 },
              heldQuantity: { value: 1.25, unitId: EACH },
              remaining: { value: 20, unitId: 'unit-oz' },
              stockBreakdown: { fullPackages: 1 },
            },
          },
        },
      })
      .holds(CreatePantryItemUsageDocument);
    const { result } = renderActions(server, {
      items: [packages(2, 16, OZ, 2)],
    });
    act(() => result.current.actions.jobs.handleConsumeItem('item-1'));
    let settled: Promise<unknown> = Promise.resolve();
    await act(async () => {
      settled = result.current.actions.jobs.handleConfirmConsume({
        ...USE_TWO,
        quantity: 12,
        usageUnitId: 'unit-oz',
      });
    });

    // 32 - 12 = 20 oz, whichever pack it came from: 1.25 packs, one unopened.
    expect(result.current.stack).toMatchObject({
      remainingNetWeight: 20,
      amountLeft: { value: 20, unitId: 'unit-oz' },
      heldQuantity: 1.25,
      quantity: 2,
      fullPackages: 1,
    });

    await server.release(CreatePantryItemUsageDocument);
    await act(async () => {
      await settled;
    });

    // Pack A 4 oz, pack B 16 oz: 1.25 packs held, one unopened, two packs.
    expect(result.current.stack).toMatchObject({
      remainingNetWeight: 20,
      heldQuantity: 1.25,
      quantity: 2,
      fullPackages: 1,
    });
  });
});

describe('wasting some', () => {
  it('keeps a queued waste, closes the modal and says what was thrown out', async () => {
    const { result, server } = renderActions(using(QUEUED));

    await waste(result);

    expect(server.requestsFor(CreatePantryItemUsageDocument)).toHaveLength(1);
    expect(result.current.stack).toMatchObject({
      quantity: 4,
      heldQuantity: 4,
    });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(saidRecorded()).toEqual(['Item item-1: 4 ea | Threw out 1 ea']);
    expect(result.current.actions.jobs.wasteModal.visible).toBe(false);
  });

  it('puts the amount back and says so when the write fails', async () => {
    const { result } = renderActions(usingFails('Server error'));

    await waste(result);

    expect(result.current.stack).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
      displayAmount: { quantity: 5 },
    });
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(result.current.actions.jobs.wasteModal.visible).toBe(false);
  });
});

describe('on a stack of pieces shown in dozens', () => {
  const eggs = (held: number) =>
    aPantryItem({
      id: 'eggs',
      quantity: held,
      unit: { symbol: 'pc' },
      displayUnit: {
        symbol: 'doz',
        of: 'pc',
        factor: 12,
        fractions: [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
        isDisplayedAsFraction: true,
      },
      displayAmount: { value: held / 12, unit: 'doz' },
    });

  const usingEggs = async (quantity: number) => {
    const { result } = renderActions(using(QUEUED), {
      items: [eggs(36)],
      shown: 'eggs',
    });
    await consume(result, { quantity, unitId: 'unit-pc', itemId: 'eggs' });
    return result.current.stack;
  };

  it('shows what is left in pieces when it is no common fraction of a dozen', async () => {
    expect(await usingEggs(25)).toMatchObject({
      heldQuantity: 11,
      displayAmount: { quantity: 11, unitId: 'unit-pc' },
    });
  });

  it('shows what is left in dozens when it is a common fraction of one', async () => {
    expect(await usingEggs(4)).toMatchObject({
      heldQuantity: 32,
      displayAmount: { quantity: 32 / 12, unitId: 'unit-doz' },
    });
  });
});

describe('restocking', () => {
  it('keeps the modal open and says so when the write fails', async () => {
    const { result } = renderActions(
      new EdgeServer().fails(
        RestockPantryItemDocument,
        new Error('Server error'),
      ),
    );

    await restock(result, 2);

    expect(result.current.stack).toMatchObject({
      quantity: 5,
      heldQuantity: 5,
    });
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(result.current.actions.jobs.restockModal.visible).toBe(true);
  });

  /** Restocks `quantity` of item-1 in `unitId`, queued, and what was sent. */
  const restockIn = async (
    quantity: number,
    unitId: string,
    item: PantryItemSeed,
  ) => {
    const server = new EdgeServer().answers(RestockPantryItemDocument, {
      restockPantryItem: null,
    });
    const { result } = renderActions(server, { items: [item] });
    act(() => {
      result.current.actions.jobs.handleRestockItem('item-1');
    });
    await act(async () => {
      await result.current.actions.jobs.handleConfirmRestock({
        ...STATED,
        quantity,
        unitId,
      });
    });
    return server.requestsFor(RestockPantryItemDocument);
  };

  it('restocks in the unit shown: 2 kg of a stack counted in grams is 2 kg', async () => {
    const flour = aPantryItem({
      id: 'item-1',
      quantity: 500,
      unit: { symbol: 'g', type: 'WEIGHT' },
    });

    expect(await restockIn(2, 'unit-kg', flour)).toEqual([
      {
        input: expect.objectContaining({
          id: 'item-1',
          stockAmount: { measured: { value: 2, unit: { id: 'unit-kg' } } },
        }),
      },
    ]);
  });

  // A stack made offline shows a unit with an empty id, which names none.
  it('restocks an amount picked in no unit in the unit the stack is counted in', async () => {
    expect(await restockIn(3, '', fiveOf('item-1'))).toEqual([
      {
        input: expect.objectContaining({
          stockAmount: { measured: { value: 3, unit: { id: EACH } } },
        }),
      },
    ]);
  });
});

describe('an amount in another unit, without an account', () => {
  it('moves the stack by what it comes to in its own unit, sending nothing', async () => {
    const { result, server } = renderActions(
      new EdgeServer(),
      flourWithoutAnAccount(1, 'kg'),
    );

    await restock(result, 500, 'unit-g');
    expect(result.current.stack).toMatchObject({ quantity: 1.5 });

    await consume(result, { quantity: 250, unitId: 'unit-g' });
    expect(result.current.stack).toMatchObject({
      quantity: 1.25,
      heldQuantity: 1.25,
      consumeUnitId: 'unit-g',
    });
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(server.received).toEqual([]);
  });

  it.each([
    { write: 'a use', record: consume },
    { write: 'waste', record: waste },
    {
      write: 'a restock',
      record: (result: Hook, { unitId }: { unitId?: string }) =>
        restock(result, 1, unitId),
    },
  ])(
    'refuses $write only the food could convert, and leaves the stack',
    async ({ record }) => {
      const { result } = renderActions(
        new EdgeServer(),
        flourWithoutAnAccount(500, 'g'),
      );

      await record(result, { unitId: 'unit-cup' });

      expect(result.current.stack).toMatchObject({ quantity: 500 });
      expect(alertService.alert).toHaveBeenCalledTimes(1);
      expect(alertService.alert).toHaveBeenCalledWith(
        expect.any(String),
        t('errors.unitNotConvertible'),
      );
    },
  );
});

// The answer's rows land as the server's, under the writes still pending.
describe('what the answer leaves on the rows', () => {
  const holding = {
    items: [
      {
        ...fiveOf('item-1'),
        batches: [aPantryItemBatch({ id: 'b-1', quantity: 1 })],
      },
    ],
  };
  const answeredBatches = (batches: { id: string; quantity: number }[]) => ({
    edges: batches.map(({ id, quantity }) => ({
      node: {
        id,
        pantryItemId: 'item-1',
        quantity: { value: quantity },
        version: 2,
      },
    })),
  });

  it('takes the amount, the last unit and what each purchase holds from a use', async () => {
    const { result } = renderActions(
      new EdgeServer().answers(CreatePantryItemUsageDocument, {
        createPantryItemUsage: {
          __typename: 'CreatePantryItemUsagePayload',
          pantryItemUsage: {
            id: 'usage-1',
            pantryItem: {
              id: 'item-1',
              remainingPortions: { value: 18, unitId: 'unit-can' },
              amountLeft: { value: 18 },
              consumeUnit: { id: 'unit-can' },
              batchesConnection: answeredBatches([
                { id: 'b-1', quantity: 0.5 },
              ]),
            },
          },
        },
      }),
      holding,
    );

    await consume(result, { purpose: 'GENERAL', unitId: 'unit-can' });

    expect(result.current.stack).toMatchObject({
      remainingPortions: 18,
      amountLeft: { value: 18 },
      consumeUnitId: 'unit-can',
    });
    expect(result.current.purchases).toMatchObject([
      { id: 'b-1', quantity: 0.5 },
    ]);
  });

  it('takes the amount and the purchase it added from a restock', async () => {
    const { result } = renderActions(
      new EdgeServer().answers(RestockPantryItemDocument, {
        restockPantryItem: {
          __typename: 'RestockPantryItemPayload',
          pantryItemUsage: {
            id: 'usage-1',
            pantryItem: {
              id: 'item-1',
              remainingPortions: { value: 18, unitId: 'unit-can' },
              amountLeft: { value: 18 },
              batchesConnection: answeredBatches([
                { id: 'b-2', quantity: 1 },
                { id: 'b-1', quantity: 1 },
              ]),
            },
          },
        },
      }),
      holding,
    );

    await restock(result);

    expect(result.current.stack).toMatchObject({
      remainingPortions: 18,
      amountLeft: { value: 18 },
    });
    expect(result.current.purchases.map(({ id }) => id)).toEqual([
      'b-1',
      'b-2',
    ]);
  });
});

describe('a refused write', () => {
  const usageUnitRefused = () =>
    new EdgeServer().answers(CreatePantryItemUsageDocument, {
      createPantryItemUsage: {
        __typename: 'ValidationError',
        code: 'UNIT_INVALID',
        message: "Cannot use in 'jar'",
        issues: [],
      },
    });

  it.each([
    {
      write: 'a use',
      server: usageUnitRefused,
      confirm: consume,
      modal: 'consumeModal',
      open: false,
      sheet: 'its sheet already closed',
    },
    {
      write: 'a waste',
      server: usageUnitRefused,
      confirm: waste,
      modal: 'wasteModal',
      open: false,
      sheet: 'its sheet already closed',
    },
    {
      write: 'a restock',
      server: () =>
        new EdgeServer().answers(RestockPantryItemDocument, {
          restockPantryItem: {
            __typename: 'ValidationError',
            code: 'UNIT_INVALID',
            message: "Cannot restock in 'slice'",
            issues: [{ path: 'unitId' }],
          },
        }),
      confirm: restock,
      modal: 'restockModal',
      open: true,
      sheet: 'its sheet still open',
    },
  ] as const)(
    'for its unit: $write says so in the app’s words, $sheet',
    async ({ server, confirm, modal, open }) => {
      const { result } = renderActions(server());

      await confirm(result);

      // The refusal's own message is unlocalizable English, so the copy is ours.
      expect(alertService.alert).toHaveBeenCalledWith(
        'Invalid unit',
        'That unit cannot be used here.',
      );
      expect(result.current.actions.jobs[modal].visible).toBe(open);
    },
  );

  const conflict = (code: 'CONFLICT' | 'VERSION_CONFLICT', message: string) =>
    new EdgeServer().answers(CreatePantryItemUsageDocument, {
      createPantryItemUsage: { __typename: 'ConflictError', code, message },
    });

  it('describes a CONFLICT by its code, not as a stale version', async () => {
    const { result } = renderActions(
      conflict('CONFLICT', 'Version conflict: expected 3, found 4'),
    );

    await consume(result);

    // One alert in the app's words; the payload's `message` is server English.
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      t('errors.codes.versionConflict'),
    );
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'Version conflict: expected 3, found 4',
    );
  });

  // The API emits VERSION_CONFLICT (not CONFLICT) for optimistic-lock failures;
  // matching only CONFLICT drops it into the generic Error alert.
  it('says a VERSION_CONFLICT changed elsewhere', async () => {
    const { result } = renderActions(
      conflict('VERSION_CONFLICT', 'Item was updated by another device'),
    );

    await consume(result);

    expect(alertService.alert).toHaveBeenCalledWith(
      'Changed elsewhere',
      t('errors.codes.versionConflict'),
    );
  });

  it('names the refused input in its own copy, never the message', async () => {
    const { result } = renderActions(
      new EdgeServer().answers(CreatePantryItemUsageDocument, {
        createPantryItemUsage: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message:
            'This item is counted in whole eggs: 0.5 pc is not a whole number',
          issues: [{ path: 'usageAmount.measured.value' }],
        },
      }),
    );

    await consume(result, { quantity: 0.5 });

    expect(alertService.alert).toHaveBeenCalledWith(
      'Error',
      t('errors.field.usageAmountMeasuredValue'),
    );
  });

  describe('in a language other than English', () => {
    const englishConflictCopy = t('errors.codes.versionConflict');
    const englishFallback = t('errors.recordUsageFailedRetry');

    beforeEach(async () => {
      await changeLanguage('es');
    });
    afterEach(async () => {
      await changeLanguage('en');
    });

    const shownCopy = () => {
      expect(alertService.alert).toHaveBeenCalledTimes(1);
      const [title, message] =
        jest.mocked(alertService.alert).mock.calls[0] ?? [];
      return `${title} ${message}`;
    };

    it('shows the app copy for a version conflict, never the server text', async () => {
      const { result } = renderActions(
        conflict('VERSION_CONFLICT', 'Item was updated by another device'),
      );
      await consume(result);

      const copy = shownCopy();
      expect(t('errors.codes.versionConflict')).not.toBe(englishConflictCopy);
      expect(copy).toContain(t('errors.codes.versionConflict'));
      expect(copy).not.toContain('updated by another device');
    });

    it('shows the action copy for an unmapped thrown error, never the server text', async () => {
      const { result } = renderActions(
        usingFails('pantry_usage_item_fk violated'),
      );
      await consume(result);

      const copy = shownCopy();
      expect(t('errors.recordUsageFailedRetry')).not.toBe(englishFallback);
      expect(copy).toContain(t('errors.recordUsageFailedRetry'));
      expect(copy).not.toContain('pantry_usage_item_fk');
    });
  });
});
