import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aPantry } from '#/test-utils/builders/pantry';
import { theReference } from '#/test-utils/builders/reference';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import {
  usePantryItemDetail,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import { holds, saidRecorded } from '#/test-utils/stockMessages';
import type { SheetLine } from '#entities/shoppingList/domain/listLine';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import { MoveShoppingItemToPantryDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  ErrorCode,
  StorageState,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { useIsCreateUnconfirmed } from '#hooks/offline/useIsCreateUnconfirmed';
import { onTutorialEvent } from '#domain/tutorialEvents';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { translateIn } from '#i18n';
import { isRecord } from '#utils/isRecord';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { useMoveToPantry } from '../useMoveToPantry';

const t = translateIn('shoppingList');

/** A bought line, as the list hands it to the move sheet. */
const BOUGHT: SheetLine = {
  id: 'line-1',
  itemName: 'Milk',
  quantity: 1,
  unitLabel: null,
  unit: null,
  item: null,
};

const MOVE: MoveToPantryInput = {
  pantryId: 'pantry-1',
  amount: { measured: { quantity: 2 } },
  landsIn: { id: 'unit-L' },
  shouldRemoveFromList: true,
};

/** list-1 holding Milk, bought unless stated, and the pantry it goes to. */
const held = (
  line: Pick<ShoppingListLineSeed, 'bought' | 'purchase'> = { bought: true },
): Seed[] => [
  aShoppingList({
    id: 'list-1',
    lines: [aListLine({ id: 'line-1', name: 'Milk', ...line })],
  }),
  aPantry({ id: 'pantry-1' }),
];

/** The stack id a move minted, as it sent it. */
const pantryItemIdOf = ({ input }: Record<string, unknown>): string =>
  isRecord(input) && typeof input.pantryItemId === 'string'
    ? input.pantryItemId
    : '';

/** The server takes the move, echoing the stack it minted. */
const echoes = (
  server: EdgeServer,
  { expiresOn }: { expiresOn?: string } = {},
) =>
  server.answersFrom(MoveShoppingItemToPantryDocument, variables => ({
    moveShoppingItemToPantry: {
      __typename: 'MoveShoppingItemToPantryPayload',
      pantryItem: {
        __typename: 'PantryItem',
        id: pantryItemIdOf(variables),
        pantryId: 'pantry-1',
        itemName: 'Milk',
        ...holds(2, 'unit-L'),
        ...(expiresOn && { expiresOn }),
      },
    },
  }));

/** The offline queue takes the move: it answers with its payload null. */
const queues = (server: EdgeServer) =>
  server.answers(MoveShoppingItemToPantryDocument, {
    moveShoppingItemToPantry: null,
  });

const refuses = (server: EdgeServer) =>
  server.answers(MoveShoppingItemToPantryDocument, {
    moveShoppingItemToPantry: {
      __typename: 'ConflictError',
      code: ErrorCode.Conflict,
      message: 'Pantry item was modified',
    },
  });

/** The move, the pantry and list it changes, and the stack a detail screen opens on. */
function onDevice(server: EdgeServer, seed = held()) {
  const onSuccess = jest.fn();
  const detail: { id: string | null } = { id: null };
  const { result, rerender } = renderHookOnDevice(
    () => ({
      mover: useMoveToPantry({ currentListId: 'list-1', onSuccess }),
      stacks: usePantryItemsIn('pantry-1'),
      stack: usePantryItemDetail(detail.id),
      unconfirmed: useIsCreateUnconfirmed(detail.id),
      lines: usePaginatedShoppingItems({ listId: 'list-1' }).state,
    }),
    { seed, link: server.link },
  );
  /** The stack the move minted, as a detail screen reads it. */
  const openMinted = () => {
    const [sent] = server.requestsFor(MoveShoppingItemToPantryDocument);
    if (!sent) throw new Error('nothing was moved');
    detail.id = pantryItemIdOf(sent);
    rerender({});
    return detail.id;
  };
  return { result, onSuccess, openMinted };
}

/** Moves a line once and lets the answer settle. */
async function moveLine(
  server: EdgeServer,
  {
    line = BOUGHT,
    input,
    seed,
  }: {
    line?: SheetLine;
    input?: Partial<MoveToPantryInput>;
    seed?: Seed[];
  } = {},
) {
  const device = onDevice(server, seed);
  let moved: boolean | undefined;
  await act(async () => {
    moved = await device.result.current.mover.moveToPantry(line, {
      ...MOVE,
      ...input,
    });
  });
  return { ...device, moved };
}

const sentInput = (server: EdgeServer) =>
  server.requestsFor(MoveShoppingItemToPantryDocument)[0]?.input;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('moving a line to the pantry', () => {
  it('sends the line, the pantry, what was bought and the day, under a pantry id of its own', async () => {
    const server = echoes(new EdgeServer());
    const { moved } = await moveLine(server);

    expect(moved).toBe(true);
    expect(sentInput(server)).toEqual(
      expect.objectContaining({
        id: 'line-1',
        pantryId: 'pantry-1',
        pantryItemId: expect.any(String),
        // An amount naming no unit lands in the one the move names.
        stockAmount: { measured: { value: 2, unit: { id: 'unit-L' } } },
        shouldRemoveFromList: true,
        // Kept by a queued replay, so an expiry counts from the day of the move.
        today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
    );
  });

  it('sends everything else that was said about it', async () => {
    const server = echoes(new EdgeServer());
    await moveLine(server, {
      input: {
        amount: { packages: { count: 2 } },
        measurementProfile: {
          portionUnitId: 'unit-can',
          portionsPerTrackingUnit: 10,
          isWholePortionsOnly: true,
        },
        storageState: StorageState.Frozen,
        expiresOn: '2024-12-31',
        shouldRemoveFromList: false,
        totalCost: 5.99,
        notes: 'Keep frozen',
      },
    });

    expect(sentInput(server)).toMatchObject({
      stockAmount: { packages: { count: 2 } },
      // Under the API's names: the app's would be refused as unknown fields.
      measurementProfile: {
        portionUnit: { id: 'unit-can' },
        portionsPerTrackingUnit: 10,
        isWholePortionsOnly: true,
      },
      storageState: StorageState.Frozen,
      expiresOn: '2024-12-31',
      shouldRemoveFromList: false,
      totalPrice: { amount: '5.99', currencyCode: 'USD' },
      notes: 'Keep frozen',
    });
  });

  it('closes, says so, tells the guide, and records it once it is done', async () => {
    const heard = jest.fn();
    const stop = onTutorialEvent(heard);

    const { onSuccess } = await moveLine(
      echoes(new EdgeServer(), { expiresOn: '2025-03-09' }),
    );
    stop();

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(saidRecorded()).toEqual([
      'Milk: 2 L | Added to your pantry · Expires Mar 9, 2025 (estimate)',
    ]);
    expect(heard).toHaveBeenCalledWith('list.movedToPantry');
    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'shopping_item_moved_to_pantry',
      {
        shopping_list_id: 'list-1',
        pantry_id: 'pantry-1',
        remove_from_list: true,
      },
    );
  });

  // The sheet closes on `onSuccess`, so a refusal keeps what was typed. A
  // conflict is a state refusal, not a stale version: one alert, by its code.
  it('keeps the sheet open on a refusal, saying why in its own words', async () => {
    const { moved, onSuccess } = await moveLine(refuses(new EdgeServer()));

    expect(moved).toBe(false);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalledWith(
      expect.anything(),
      'Pantry item was modified',
    );
  });

  it('reads as not done when it cannot be sent', async () => {
    const server = new EdgeServer().fails(
      MoveShoppingItemToPantryDocument,
      new Error('network down'),
    );
    const { moved } = await moveLine(server);

    expect(moved).toBe(false);
    expect(alertService.alert).toHaveBeenCalledWith(
      t('labels.error'),
      expect.any(String),
    );
  });

  // A detail read on an id the server has not seen yet 404s.
  it('holds the new stack back from detail reads until the server has it', async () => {
    const server = echoes(new EdgeServer()).holds(
      MoveShoppingItemToPantryDocument,
    );
    const { result, openMinted } = onDevice(server);

    let moving: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      moving = result.current.mover.moveToPantry(BOUGHT, MOVE);
    });
    await server.receives(MoveShoppingItemToPantryDocument);
    openMinted();
    expect(result.current.unconfirmed).toBe(true);

    await server.release();
    await act(async () => {
      await moving;
    });
    expect(result.current.unconfirmed).toBe(false);
  });
});

describe('the pantry, as the move shows it', () => {
  const stackIds = (stacks: readonly { id: string }[] | undefined) =>
    stacks?.map(({ id }) => id);

  it('holds the stack it adds, under the id it sent', async () => {
    const { result, openMinted } = await moveLine(queues(new EdgeServer()));

    expect(stackIds(result.current.stacks)).toEqual([openMinted()]);
  });

  it('shows the stack as a detail screen reads it, offline', async () => {
    const { result, openMinted } = await moveLine(queues(new EdgeServer()), {
      input: { amount: { measured: { quantity: 5 } }, totalCost: 0.59 },
      seed: held({ purchase: { at: { id: 'store-1', name: 'ALDI' } } }),
    });
    openMinted();

    expect(result.current.stack).toMatchObject({
      name: 'Milk',
      quantity: 5,
      storeName: 'ALDI',
    });
  });

  // The server counts packages of a counted line in its unit, and sizes those
  // of a weighed one (line size, catalog pack, else the line's amount each).
  // Until it answers, a weighed line's row claims no unit, so no weight is invented.
  it.each([
    ['two of a counted line', UnitType.Count, 'unit-line'],
    ['two packages, in no unit yet, on a weighed line', UnitType.Weight, ''],
  ])(
    'shows two packages as %s until the server answers',
    async (_, type, shownUnitId) => {
      const { result, openMinted } = await moveLine(queues(new EdgeServer()), {
        seed: [
          ...held(),
          theReference({
            units: [{ id: 'unit-line', symbol: 'lu', type }],
          }),
        ],
        line: {
          ...BOUGHT,
          unit: {
            id: 'unit-line',
            name: 'line unit',
            symbol: 'lu',
            type,
          },
        },
        input: { amount: { packages: { count: 2 } }, totalCost: 3.98 },
      });
      openMinted();

      expect(result.current.stack).toMatchObject({
        quantity: 2,
        unit: { id: shownUnitId },
      });
    },
  );

  it('takes back the stack when refused', async () => {
    const { result, openMinted } = await moveLine(refuses(new EdgeServer()));
    openMinted();

    expect(result.current.stack).toBeNull();
    expect(result.current.stacks).toEqual([]);
  });

  // A different id means the server restocked a stack it held.
  it('drops the stack it showed when the server restocks another', async () => {
    const server = new EdgeServer().answers(MoveShoppingItemToPantryDocument, {
      moveShoppingItemToPantry: {
        __typename: 'MoveShoppingItemToPantryPayload',
        pantryItem: {
          __typename: 'PantryItem',
          id: 'held-stack',
          pantryId: 'pantry-1',
        },
      },
    });
    const { result, openMinted } = await moveLine(server);
    openMinted();

    expect(result.current.stack).toBeNull();
    expect(stackIds(result.current.stacks)).toEqual(['held-stack']);
  });

  it("shows the server's default expiry once the answer lands", async () => {
    const server = echoes(new EdgeServer(), { expiresOn: '2026-10-12' });
    const { result, openMinted } = await moveLine(server, {
      input: { shouldRemoveFromList: false },
    });
    openMinted();

    expect(result.current.stack?.expiresOn).toBe('2026-10-12');
  });
});

describe('the list, as the move shows it', () => {
  /** The server keeps the line: bought, and stamped. */
  const keeps = (server: EdgeServer) =>
    server.answersFrom(MoveShoppingItemToPantryDocument, variables => ({
      moveShoppingItemToPantry: {
        __typename: 'MoveShoppingItemToPantryPayload',
        pantryItem: { __typename: 'PantryItem', id: pantryItemIdOf(variables) },
        shoppingListItem: {
          __typename: 'ShoppingListItem',
          id: 'line-1',
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
          purchaseInfo: {
            __typename: 'ShoppingListItemPurchaseInfo',
            isPurchased: true,
            movedToPantryAt: '2026-10-12T10:00:00.000Z',
          },
        },
      },
    }));

  const idsOn = (
    lines: ReturnType<typeof usePaginatedShoppingItems>['state'],
    bought: boolean,
  ) => (bought ? lines.purchased : lines.unpurchased).items.map(({ id }) => id);

  // Offline neither an answer nor a replay takes the line off; the move does,
  // and keeps the row so a refused replay can put it back.
  it.each([
    ['takes the line off at once', queues, []],
    ['brings the line back when the move is refused', refuses, ['line-1']],
  ] as const)('%s', async (_, answer, shown) => {
    const { result } = await moveLine(answer(new EdgeServer()));

    expect(idsOn(result.current.lines, true)).toEqual(shown);
  });

  // The API marks a kept line bought and stamps it, whatever its state; the
  // stamp stops the row offering the move. A refusal leaves it where it was.
  it.each([
    ['an open line', false, 'done', keeps, true],
    ['an open line', false, 'queued', queues, true],
    ['a bought line', true, 'done', keeps, true],
    ['a bought line', true, 'queued', queues, true],
    ['a bought line', true, 'refused', refuses, false],
    ['an open line', false, 'refused', refuses, false],
  ] as const)(
    'keeps %s on the list once %s',
    async (_, bought, _how, answer, stamped) => {
      const lands = stamped || bought;

      const { result } = await moveLine(answer(new EdgeServer()), {
        seed: held({ bought }),
        input: { shouldRemoveFromList: false },
      });

      const { lines } = result.current;
      expect(idsOn(lines, lands)).toEqual(['line-1']);
      expect(idsOn(lines, !lands)).toEqual([]);
      const [line] = (lands ? lines.purchased : lines.unpurchased).items;
      expect(line?.purchaseInfo.movedToPantryAt).toEqual(
        stamped ? expect.any(String) : null,
      );
    },
  );
});
