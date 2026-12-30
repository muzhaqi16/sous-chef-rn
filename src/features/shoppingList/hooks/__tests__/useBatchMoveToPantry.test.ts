import { act } from '@testing-library/react-native';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import {
  EdgeServer,
  queueDrained,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { counted } from '#/test-utils/countedEvents';
import { dueForReview } from '#/test-utils/reviewPrompt';
import { aHome } from '#/test-utils/builders/home';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import { theKitchenUnits } from '#/test-utils/builders/reference';
import {
  usePantryItemBatches,
  usePantryItemsIn,
} from '#entities/pantryItem/pantryItemData';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { alertService } from '#services/alertService';
import { Telemetry } from '#services/telemetry';
import { onTutorialEvent } from '#domain/tutorialEvents';
import { MovePurchasedItemsToPantryDocument } from '../useBatchMoveToPantry.generated';
import { useBatchMoveToPantry } from '../useBatchMoveToPantry';

const t = translateIn('shoppingList');

type Line = {
  __typename: 'MovePurchasedLineOutcome';
  shoppingListItemId: string;
  didSucceed: boolean;
  failure: {
    __typename: 'BatchElementFailure';
    code: ErrorCode;
    errorId: string | null;
  } | null;
};

const stocked = (id: string): Line => ({
  __typename: 'MovePurchasedLineOutcome',
  shoppingListItemId: id,
  didSucceed: true,
  failure: null,
});
const failedLine = (
  id: string,
  code: ErrorCode,
  errorId: string | null = null,
): Line => ({
  __typename: 'MovePurchasedLineOutcome',
  shoppingListItemId: id,
  didSucceed: false,
  failure: { __typename: 'BatchElementFailure', code, errorId },
});

/** What the server says it did: lines moved now, moved before, and failed. */
function answered({
  moved = [],
  alreadyThere = [],
  failed = [],
}: {
  moved?: string[];
  alreadyThere?: string[];
  failed?: Line[];
}) {
  return {
    results: [...moved, ...alreadyThere].map(stocked).concat(failed),
    summary: {
      total: moved.length + alreadyThere.length + failed.length,
      succeeded: moved.length,
      skipped: alreadyThere.length,
      failed: failed.length,
    },
  };
}

interface Move {
  /** What the server says it did. */
  answer?: ReturnType<typeof answered>;
  /** How it answers instead: a refusal, or the queue holding the move. */
  respond?: (server: EdgeServer) => EdgeServer;
  /** The bought lines on screen, and what the phone calls each. */
  onScreen?: string[];
  names?: Record<string, string>;
  /** Whether the person may take lines off the list. */
  canRemoveItems?: boolean;
  listId?: string;
}

/** Presses Move all on a list and lets the answer settle. */
async function moveAll({
  answer = answered({ moved: ['line-1'] }),
  respond = server =>
    server.answers(MovePurchasedItemsToPantryDocument, {
      movePurchasedItemsToPantry: {
        __typename: 'MovePurchasedItemsToPantryPayload',
        ...answer,
      },
    }),
  onScreen = ['line-1'],
  names = {},
  canRemoveItems = true,
  listId = 'list-1',
}: Move = {}) {
  const server = respond(new EdgeServer());
  const onSuccess = jest.fn();
  const { result } = renderHookOnDevice(
    () =>
      useBatchMoveToPantry({
        currentListId: listId || undefined,
        purchasedItems: onScreen.map(id => ({ id })),
        canRemoveItems,
        onSuccess,
      }),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aShoppingList({
          id: 'list-1',
          lines: Object.entries(names).map(([id, name]) =>
            aListLine({ id, name, bought: true }),
          ),
        }),
      ],
      link: server.link,
    },
  );
  await act(async () => {
    await result.current.batchMoveToPantry();
  });
  return {
    sent: server.requestsFor(MovePurchasedItemsToPantryDocument),
    onSuccess,
  };
}

/** The OS's rating prompt, on a device due to ask for one. */
let reviewAsked: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  reviewAsked = dueForReview();
});

describe('moving every bought line to the pantry', () => {
  it('asks for a list first, and sends nothing', async () => {
    const { sent } = await moveAll({ listId: '' });

    expect(toastService.error).toHaveBeenCalledWith(
      t('moveToPantry.noListSelected'),
    );
    expect(sent).toHaveLength(0);
  });

  it.each([
    { may: 'may', canRemoveItems: true },
    { may: 'may not', canRemoveItems: false },
  ])(
    'sends the list, the day, and a pantry id of its own for each line on screen, for a person who $may take lines off',
    async ({ canRemoveItems }) => {
      const { sent } = await moveAll({
        onScreen: ['line-1', 'line-2'],
        canRemoveItems,
      });

      const [variables] = sent;
      expect(variables).toMatchObject({
        input: {
          shoppingListId: 'list-1',
          today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          shouldRemoveFromList: canRemoveItems,
          lines: [
            expect.objectContaining({ shoppingListItemId: 'line-1' }),
            expect.objectContaining({ shoppingListItemId: 'line-2' }),
          ],
        },
      });
      const input: unknown = variables?.input;
      const ids = new Set(
        (isMoveInput(input) ? input.lines : []).map(line => line.pantryItemId),
      );
      expect(ids.size).toBe(2);
    },
  );

  it.each([
    [
      'what it moved',
      answered({ moved: ['line-1', 'line-2', 'line-3'] }),
      'success',
      t('moveToPantry.movedItems', { count: 3, skipped: '' }),
    ],
    [
      'what it moved, and what was there already',
      answered({ moved: ['line-1', 'line-2'], alreadyThere: ['line-3'] }),
      'success',
      t('moveToPantry.movedItems', {
        count: 2,
        skipped: t('moveToPantry.alreadyThereSuffix', { count: 1 }),
      }),
    ],
    [
      'that it was all there already',
      answered({ alreadyThere: ['line-1', 'line-2'] }),
      'info',
      t('moveToPantry.allAlreadyThere', { count: 2 }),
    ],
    [
      'that nothing was left to move',
      answered({}),
      'info',
      t('moveToPantry.nothingLeftToMove'),
    ],
    [
      'that nothing moved when every line failed',
      answered({ failed: [failedLine('bread', ErrorCode.ValidationFailed)] }),
      'info',
      t('moveToPantry.noItemsMoved'),
    ],
  ] as const)('says %s', async (_, answer, tone, said) => {
    await moveAll({ answer });

    expect(toastService[tone]).toHaveBeenCalledWith(said);
  });

  it('names up to three lines that failed as the list does, and never why', async () => {
    const names = { bread: 'Bread', unnamed: ' ', eggs: 'Eggs', jam: 'Jam' };
    const failed = Object.keys(names);
    await moveAll({
      onScreen: ['line-1', ...failed],
      names,
      answer: answered({
        moved: ['line-1'],
        failed: failed.map(id => failedLine(id, ErrorCode.ValidationFailed)),
      }),
    });

    expect(toastService.error).toHaveBeenCalledWith(
      t('moveToPantry.failedItems', { count: 4, names: 'Bread, Item, Eggs' }),
    );
  });

  it('records what moved, and why lines failed, which the person never sees', async () => {
    await moveAll({
      answer: answered({
        moved: ['line-1'],
        alreadyThere: ['line-2'],
        failed: [
          failedLine('bread', ErrorCode.ValidationFailed, 'log-42'),
          failedLine('milk', ErrorCode.InternalServerError, 'log-43'),
          failedLine('eggs', ErrorCode.ValidationFailed),
        ],
      }),
    });

    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'batch_move_purchased_to_pantry',
      {
        shopping_list_id: 'list-1',
        state: 'recorded',
        moved_count: 1,
        already_in_pantry_count: 1,
        failed_count: 3,
        // Distinct and sorted: three failures, two causes.
        failed_codes: `${ErrorCode.InternalServerError},${ErrorCode.ValidationFailed}`,
        // Only the ids that exist.
        failed_error_ids: 'log-42,log-43',
      },
    );
  });

  it('closes, asks for a review, and tells the guide once something moved', async () => {
    const heard = jest.fn();
    const stop = onTutorialEvent(heard);

    const { onSuccess } = await moveAll();
    stop();

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(reviewAsked).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith('list.movedToPantry');
  });

  it('closes on a move that moved nothing, asking for no review', async () => {
    const { onSuccess } = await moveAll({ answer: answered({}) });

    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(reviewAsked).not.toHaveBeenCalled();
  });

  it('stays open on a refusal, which it alerts, changing nothing', async () => {
    const { onSuccess } = await moveAll({
      respond: server =>
        server.answers(MovePurchasedItemsToPantryDocument, {
          movePurchasedItemsToPantry: {
            __typename: 'ForbiddenError',
            code: ErrorCode.Forbidden,
            message: 'No',
          },
        }),
    });

    expect(alertService.alert).toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(reviewAsked).not.toHaveBeenCalled();
  });

  // The input names only the list, and the lines on screen are one page of it,
  // so a queued move cannot know how many the server will move.
  it('says a queued move will go once online, with no count, and closes', async () => {
    const { onSuccess } = await moveAll({
      respond: server =>
        server.answers(MovePurchasedItemsToPantryDocument, {
          movePurchasedItemsToPantry: null,
        }),
    });

    expect(toastService.success).toHaveBeenCalledWith(t('moveToPantry.queued'));
    expect(counted('batch_move_purchased_to_pantry')).toMatchObject([
      { state: 'queued', failed_count: 0 },
    ]);
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(reviewAsked).toHaveBeenCalledTimes(1);
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('the lines and the pantry, as the move shows them', () => {
  const HOME = { id: 'h1', name: 'Family' };
  // Milk is bought and waits to be put away; Eggs went to the pantry before.
  const seed = [
    anAccount({ id: 'user-1' }),
    aHome({ ...HOME, pantries: ['pantry-1'] }),
    aShoppingList({
      id: 'list-1',
      home: HOME,
      lines: [
        aListLine({
          id: 'line-1',
          name: 'Milk',
          quantity: 2,
          bought: true,
          purchase: { quantity: 3 },
        }),
        aListLine({
          id: 'line-2',
          name: 'Eggs',
          bought: true,
          stockedAt: '2026-12-01T10:00:00.000Z',
        }),
      ],
    }),
  ];

  /** The stack id the move minted for `lineId`, as it sent it. */
  const mintedFor = (server: EdgeServer, lineId: string) => {
    const [sent] = server.requestsFor(MovePurchasedItemsToPantryDocument);
    const input: unknown = sent?.input;
    const line = (isMoveInput(input) ? input.lines : []).find(
      each => each.shoppingListItemId === lineId,
    );
    if (!line) throw new Error(`nothing was minted for ${lineId}`);
    return line.pantryItemId;
  };

  /** The server moves Milk onto `stackId`, or onto the stack it minted. */
  const movesMilk = (
    server: EdgeServer,
    stackId?: string,
    failedToo: Line[] = [],
  ) =>
    server.answersFrom(MovePurchasedItemsToPantryDocument, variables => {
      const input: unknown = variables.input;
      const minted = (isMoveInput(input) ? input.lines : []).find(
        each => each.shoppingListItemId === 'line-1',
      );
      return {
        movePurchasedItemsToPantry: {
          __typename: 'MovePurchasedItemsToPantryPayload',
          results: [
            {
              __typename: 'MovePurchasedLineOutcome',
              shoppingListItemId: 'line-1',
              didSucceed: true,
              failure: null,
              pantryItem: {
                __typename: 'PantryItem',
                id: stackId ?? minted?.pantryItemId ?? '',
                pantryId: 'pantry-1',
                itemName: 'Milk',
                quantity: { __typename: 'Quantity', value: 3 },
              },
              shoppingListItem: {
                __typename: 'ShoppingListItem',
                id: 'line-1',
                shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
                purchaseInfo: {
                  __typename: 'ShoppingListItemPurchaseInfo',
                  isPurchased: true,
                  movedToPantryAt: '2026-12-10T10:00:00.000Z',
                },
              },
            },
            ...failedToo,
          ],
          summary: {
            total: 1 + failedToo.length,
            succeeded: 1,
            skipped: 0,
            failed: failedToo.length,
          },
        },
      };
    });

  /** The move made while the server cannot be reached, as the device holds it. */
  async function moveOffline(server: EdgeServer) {
    server.fails(
      MovePurchasedItemsToPantryDocument,
      new NetworkRequestError('Network request failed'),
      { times: 1 },
    );
    const { result } = renderHookOnDevice(
      () => ({
        mover: useBatchMoveToPantry({
          currentListId: 'list-1',
          purchasedItems: [{ id: 'line-1' }, { id: 'line-2' }],
          canRemoveItems: true,
        }),
        stacks: usePantryItemsIn('pantry-1'),
        lines: usePaginatedShoppingItems({ listId: 'list-1' }).state,
      }),
      { seed, link: server.link, realLinks: true },
    );
    await act(async () => {
      await result.current.mover.batchMoveToPantry();
    });
    return result;
  }

  const listed = (
    lines: ReturnType<typeof usePaginatedShoppingItems>['state'],
  ) => lines.purchased.items.map(({ id }) => id);

  it('takes the bought lines off the list at once, offline, and sends the move once the server answers', async () => {
    const server = movesMilk(new EdgeServer());
    const result = await moveOffline(server);

    expect(toastService.success).toHaveBeenCalledWith(t('moveToPantry.queued'));
    expect(result.current.stacks).toEqual([
      expect.objectContaining({
        id: mintedFor(server, 'line-1'),
        name: 'Milk',
        quantity: 3,
      }),
    ]);
    expect(listed(result.current.lines)).toEqual(['line-2']);

    await queueDrained();

    expect(server.requestsFor(MovePurchasedItemsToPantryDocument)).toHaveLength(
      2,
    );
    expect(result.current.stacks?.map(({ id }) => id)).toEqual([
      mintedFor(server, 'line-1'),
    ]);
    // The answer states the line it removed, which stays off the list.
    expect(listed(result.current.lines)).toEqual(['line-2']);
  });

  it('keeps on the list a line the server failed to move', async () => {
    const server = movesMilk(new EdgeServer(), undefined, [
      failedLine('line-3', ErrorCode.ValidationFailed),
    ]);
    const { result } = renderHookOnDevice(
      () => ({
        mover: useBatchMoveToPantry({
          currentListId: 'list-1',
          purchasedItems: [{ id: 'line-1' }, { id: 'line-3' }],
          canRemoveItems: true,
        }),
        stacks: usePantryItemsIn('pantry-1'),
        lines: usePaginatedShoppingItems({ listId: 'list-1' }).state,
      }),
      {
        seed: [
          ...seed.slice(0, 2),
          aShoppingList({
            id: 'list-1',
            home: HOME,
            lines: [
              aListLine({ id: 'line-1', name: 'Milk', bought: true }),
              aListLine({ id: 'line-3', name: 'Bread', bought: true }),
            ],
          }),
        ],
        link: server.link,
        realLinks: true,
      },
    );

    await act(async () => {
      await result.current.mover.batchMoveToPantry();
    });

    expect(listed(result.current.lines)).toEqual(['line-3']);
    expect(result.current.stacks?.map(({ name }) => name)).toEqual(['Milk']);
  });

  it('moves them on the phone without an account, and counts them', async () => {
    const server = new EdgeServer();
    const { result } = renderHookOnDevice(
      () => ({
        mover: useBatchMoveToPantry({
          currentListId: 'list-1',
          purchasedItems: [{ id: 'line-1' }, { id: 'line-2' }],
          canRemoveItems: true,
        }),
        stacks: usePantryItemsIn('pantry-1'),
        lines: usePaginatedShoppingItems({ listId: 'list-1' }).state,
      }),
      {
        seed: [aDeviceProfile({ id: 'user-1' }), ...seed.slice(1)],
        link: server.link,
        realLinks: true,
      },
    );

    await act(async () => {
      await result.current.mover.batchMoveToPantry();
    });

    expect(toastService.success).toHaveBeenCalledWith(
      t('moveToPantry.movedItems', {
        count: 1,
        skipped: t('moveToPantry.alreadyThereSuffix', { count: 1 }),
      }),
    );
    expect(result.current.stacks).toEqual([
      expect.objectContaining({ name: 'Milk', quantity: 3 }),
    ]);
    expect(listed(result.current.lines)).toEqual(['line-2']);
    expect(server.requestsFor(MovePurchasedItemsToPantryDocument)).toEqual([]);
  });

  it('adds a line to the stack held of its food without an account, at the price paid and the store it was bought at', async () => {
    const { result } = renderHookOnDevice(
      () => ({
        mover: useBatchMoveToPantry({
          currentListId: 'list-1',
          purchasedItems: [{ id: 'line-1' }],
          canRemoveItems: true,
        }),
        stacks: usePantryItemsIn('pantry-1'),
        packages: usePantryItemBatches('milk'),
      }),
      {
        seed: [
          aDeviceProfile({ id: 'user-1' }),
          aHome({ ...HOME, pantries: ['pantry-1'] }),
          aPantry({
            id: 'pantry-1',
            homeId: HOME.id,
            isDefault: true,
            items: [
              aPantryItem({
                id: 'milk',
                name: 'Milk',
                quantity: 2,
                batches: [aPantryItemBatch({ id: 'a', quantity: 2 })],
              }),
            ],
          }),
          aShoppingList({
            id: 'list-1',
            home: HOME,
            lines: [
              aListLine({
                id: 'line-1',
                name: 'milk',
                quantity: 3,
                bought: true,
                purchase: {
                  price: { amount: 1.5, currencyCode: 'USD' },
                  at: { id: 'store-1', name: 'ALDI' },
                },
              }),
            ],
          }),
          theKitchenUnits(),
        ],
        realLinks: true,
      },
    );

    await act(async () => {
      await result.current.mover.batchMoveToPantry();
    });

    expect(result.current.stacks).toMatchObject([{ id: 'milk', quantity: 5 }]);
    expect(result.current.packages).toHaveLength(2);
    expect(result.current.packages).toContainEqual(
      expect.objectContaining({
        quantity: 3,
        unitPrice: expect.objectContaining({
          money: { amount: 1.5, currencyCode: 'USD' },
        }),
        store: { id: 'store-1', name: 'ALDI' },
      }),
    );
  });

  it('says what stayed behind without an account, from a list in no home', async () => {
    const { result } = renderHookOnDevice(
      () =>
        useBatchMoveToPantry({
          currentListId: 'list-2',
          purchasedItems: [{ id: 'line-9' }],
          canRemoveItems: true,
        }),
      {
        seed: [
          aDeviceProfile(),
          aShoppingList({
            id: 'list-2',
            lines: [aListLine({ id: 'line-9', name: 'Bread', bought: true })],
          }),
        ],
        realLinks: true,
      },
    );

    await act(async () => {
      await result.current.batchMoveToPantry();
    });

    expect(toastService.success).not.toHaveBeenCalled();
    expect(toastService.error).toHaveBeenCalledWith(
      t('moveToPantry.failedItems', { count: 1, names: 'Bread' }),
    );
  });

  // A line's minted id names a stack only where the move makes one: one the
  // pantry held is restocked, by its own id.
  it('drops the stack it showed when the server restocks one it held', async () => {
    const server = movesMilk(new EdgeServer(), 'held-stack');
    const result = await moveOffline(server);

    await queueDrained();

    expect(result.current.stacks?.map(({ id }) => id)).toEqual(['held-stack']);
  });
});

function isMoveInput(input: unknown): input is {
  lines: { shoppingListItemId: string; pantryItemId: string }[];
} {
  return (
    typeof input === 'object' &&
    input !== null &&
    'lines' in input &&
    Array.isArray(input.lines)
  );
}
