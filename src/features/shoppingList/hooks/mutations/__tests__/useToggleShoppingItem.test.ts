import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { alertService } from '#services/alertService';
import {
  type MockDataFor,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  heldLine,
  heldLineIds,
  holdListsInReplica,
  landLines,
  landLists,
  listLine,
  type ListLine,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import type { ShoppingListItemPurchaseInfoFragment } from '#features/shoppingList/graphql/shoppingListFragments.generated';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useToggleShoppingItem } from '../useToggleShoppingItem';
import { money } from '#/test-utils/fixtures/money';

holdListsInReplica();

type Answer = MockDataFor<
  typeof UpdateShoppingListItemDocument
>['updateShoppingListItem'];

/** A line on the list at version 3. */
const line = (bought: boolean, movedToPantryAt: string | null = null) => ({
  ...listLine('line-1', 'Milk', { bought, movedToPantryAt }),
  version: 3,
});

/** The server's answer for the line, now in `bought`'s state. */
const applied = (bought: boolean): Answer => ({
  __typename: 'UpdateShoppingListItemPayload',
  shoppingListItem: {
    __typename: 'ShoppingListItem',
    id: 'line-1',
    version: 4,
    shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
    purchaseInfo: {
      __typename: 'ShoppingListItemPurchaseInfo',
      isPurchased: bought,
      movedToPantryAt: null,
    },
  },
});

/** A purchase the line cannot be recorded against: it has no name. */
const NAMELESS: Answer = {
  __typename: 'ValidationError',
  code: ErrorCode.ValidationFailed,
  // Server English; the app shows its own copy for the field.
  message: 'This item has no name to record a purchase against.',
  issues: [{ path: 'itemName' }],
};

interface Setup {
  /** The lines the list's two tabs hold; none seeds nothing. */
  lines?: ListLine[];
  /** The line's purchase record beyond what the list reads. */
  record?: Partial<ShoppingListItemPurchaseInfoFragment>;
  answer?: Answer;
  /** The answer comes only once the test releases it. */
  held?: boolean;
  listId?: string | null;
}

function renderToggle({
  lines = [line(false)],
  record,
  answer = applied(true),
  held = false,
  listId = 'list-1',
}: Setup = {}) {
  const cache = makeCache();
  landLists([{ __typename: 'ShoppingList', id: 'list-1', currency: 'USD' }]);
  landLines(
    'list-1',
    lines.map(onList =>
      record && onList.id === 'line-1'
        ? { ...onList, purchaseInfo: { ...onList.purchaseInfo, ...record } }
        : onList,
    ),
  );
  // The writes show in the rows, as on the device.
  attachReplicaForSeeds(cache);
  const sent = recordMock(UpdateShoppingListItemDocument, {
    data: { updateShoppingListItem: answer },
    held,
  });
  const { result } = renderHookWithApollo(
    () => useToggleShoppingItem({ listId }),
    { cache, operationMocks: [sent.mock] },
  );
  return { hook: result, sent };
}

const shownIn = (isPurchased: boolean) => heldLineIds('list-1', isPurchased);

/** The line's purchase record as the device shows it now. */
const recordOf = (id: string) => heldLine(id)?.purchaseInfo;

const purchaseSent = (sent: ReturnType<typeof renderToggle>['sent']) =>
  sent.fired.map(variables => variables.input);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('a tick', () => {
  it('sends the flag alone at the cached version, and moves the line to the bought', async () => {
    const { hook, sent } = renderToggle();

    let ticked: unknown;
    await act(async () => {
      ticked = await hook.current.toggleItem('line-1');
    });

    expect(purchaseSent(sent)).toEqual([
      {
        idempotencyKey: expect.any(String),
        id: 'line-1',
        version: 3,
        purchaseTracking: { isPurchased: true },
      },
    ]);
    expect(ticked).toMatchObject({ id: 'line-1' });
    expect(shownIn(false)).toEqual([]);
    expect(shownIn(true)).toEqual(['line-1']);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  // The server refuses amounts beside an un-tick.
  it('un-ticks a bought line with nothing beside the flag', async () => {
    const { hook, sent } = renderToggle({
      lines: [line(true)],
      record: { purchasedQuantity: 3, purchasedPrice: money(4.5) },
      answer: applied(false),
    });

    await act(async () => {
      await hook.current.toggleItem('line-1');
    });

    expect(purchaseSent(sent)).toEqual([
      expect.objectContaining({ purchaseTracking: { isPurchased: false } }),
    ]);
    expect(shownIn(false)).toEqual(['line-1']);
  });

  it.each([
    [
      'names the product a tick bought',
      false,
      { isPurchased: true, purchasedItem: { variation: 'var-1' } },
    ],
    ['never on an un-tick', true, { isPurchased: false }],
  ])('%s', async (_, bought, tracked) => {
    const { hook, sent } = renderToggle({
      lines: [line(bought)],
      answer: applied(!bought),
    });

    await act(async () => {
      await hook.current.toggleItem('line-1', { variation: 'var-1' });
    });

    expect(purchaseSent(sent)).toEqual([
      expect.objectContaining({ purchaseTracking: tracked }),
    ]);
  });

  it('keeps a queued tick, and says it went', async () => {
    const { hook } = renderToggle({ answer: null });

    let ticked: unknown;
    await act(async () => {
      ticked = await hook.current.toggleItem('line-1');
    });

    expect(ticked).toBe(true);
    expect(shownIn(true)).toEqual(['line-1']);
  });

  it('drops a refused tick, saying why on the field it names', async () => {
    const { hook } = renderToggle({ answer: NAMELESS });

    let ticked: unknown;
    await act(async () => {
      ticked = await hook.current.toggleItem('line-1');
    });

    expect(ticked).toBe(false);
    expect(shownIn(false)).toEqual(['line-1']);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.anything(),
      t('errors.field.itemName'),
    );
  });
});

describe("store mode's claim", () => {
  it('puts an open line in the cart, naming the product bought', async () => {
    const { hook, sent } = renderToggle();

    await act(async () => {
      await hook.current.claimPurchased('line-1', { variation: 'var-1' });
    });

    expect(purchaseSent(sent)).toEqual([
      expect.objectContaining({
        purchaseTracking: {
          isPurchased: true,
          purchasedItem: { variation: 'var-1' },
        },
      }),
    ]);
    expect(shownIn(true)).toEqual(['line-1']);
  });

  // Another member may have ticked it: a claim never takes it back out.
  it('keeps a line already in the cart there, counted once however often it is sent', async () => {
    const { hook, sent } = renderToggle({ lines: [line(true)] });

    await act(async () => {
      await hook.current.claimPurchased('line-1');
    });
    await act(async () => {
      await hook.current.claimPurchased('line-1');
    });

    expect(purchaseSent(sent)).toEqual([
      expect.objectContaining({ purchaseTracking: { isPurchased: true } }),
      expect.objectContaining({ purchaseTracking: { isPurchased: true } }),
    ]);
    expect(shownIn(true)).toEqual(['line-1']);
    expect(shownIn(false)).toEqual([]);
  });
});

describe('a recorded purchase', () => {
  it('sends the amounts and the product, and shows the line bought at once', async () => {
    const { hook, sent } = renderToggle();

    let recorded: unknown;
    await act(async () => {
      recorded = await hook.current.recordPurchase(
        'line-1',
        { purchasedQuantity: 2, purchasedPrice: 4.5 },
        { variation: 'var-1' },
      );
    });

    expect(recorded).toBe(true);
    expect(purchaseSent(sent)).toEqual([
      {
        idempotencyKey: expect.any(String),
        id: 'line-1',
        version: 3,
        purchaseTracking: {
          isPurchased: true,
          purchasedQuantity: 2,
          purchasedPrice: { amount: 4.5, currencyCode: 'USD' },
          purchasedItem: { variation: 'var-1' },
        },
      },
    ]);
    expect(shownIn(true)).toEqual(['line-1']);
  });

  it('shows the line bought while it is sent', async () => {
    const { hook, sent } = renderToggle({ held: true });

    let recording: Promise<boolean> = Promise.resolve(false);
    await act(async () => {
      recording = hook.current.recordPurchase('line-1', {
        purchasedQuantity: 1,
        purchasedPrice: null,
      });
    });

    expect(shownIn(true)).toEqual(['line-1']);
    await act(async () => {
      sent.release();
      await recording;
    });
  });

  it('keeps the amounts the server recorded', async () => {
    const { hook } = renderToggle({
      record: {},
      answer: {
        __typename: 'UpdateShoppingListItemPayload',
        shoppingListItem: {
          __typename: 'ShoppingListItem',
          id: 'line-1',
          version: 4,
          shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
          purchaseInfo: {
            __typename: 'ShoppingListItemPurchaseInfo',
            isPurchased: true,
            movedToPantryAt: null,
            purchasedQuantity: 2,
            purchasedPrice: money(4.5),
          },
        },
      },
    });

    await act(async () => {
      await hook.current.recordPurchase('line-1', {
        purchasedQuantity: 2,
        purchasedPrice: 4.5,
      });
    });

    // The write's layer gives way to the answer.
    expect(recordOf('line-1')).toMatchObject({
      purchasedQuantity: 2,
      purchasedPrice: { amount: 4.5 },
    });
  });

  it('sends no price when none was paid, and drops a refused record, saying why', async () => {
    const { hook, sent } = renderToggle({ answer: NAMELESS });

    let recorded: unknown;
    await act(async () => {
      recorded = await hook.current.recordPurchase('line-1', {
        purchasedQuantity: 2,
        purchasedPrice: null,
      });
    });

    expect(recorded).toBe(false);
    expect(purchaseSent(sent)).toEqual([
      expect.objectContaining({
        purchaseTracking: { isPurchased: true, purchasedQuantity: 2 },
      }),
    ]);
    expect(shownIn(false)).toEqual(['line-1']);
    expect(alertService.alert).toHaveBeenCalledWith(
      expect.anything(),
      t('errors.field.itemName'),
    );
  });
});

describe('a change it cannot send', () => {
  const unsendable: [string, 'toggleItem' | 'recordPurchase', Setup][] = [
    ['a tick with no list', 'toggleItem', { listId: null }],
    ['a tick of a line it does not hold', 'toggleItem', { lines: [] }],
    ['a record with no list', 'recordPurchase', { listId: null }],
    ['a record of a line it does not hold', 'recordPurchase', { lines: [] }],
  ];
  it.each(unsendable)(
    'says so for %s, sending nothing',
    async (_, change, setup) => {
      const { hook, sent } = renderToggle(setup);

      let done: unknown;
      await act(async () => {
        done =
          change === 'toggleItem'
            ? await hook.current.toggleItem('line-1')
            : await hook.current.recordPurchase('line-1', {
                purchasedQuantity: 1,
                purchasedPrice: 3,
              });
      });

      expect(done).toBe(false);
      expect(sent.fired).toEqual([]);
      expect(alertService.alert).toHaveBeenCalledWith(
        t('labels.error'),
        t('errors.updateItemFailed'),
      );
    },
  );
});

describe('the stocked stamp', () => {
  // The server clears it on an un-tick, and the bulk move acts on the line.
  it('goes when the line is un-ticked, and stays gone when it is ticked again', async () => {
    const { hook } = renderToggle({
      lines: [line(true, '2026-08-28T10:00:00.000Z')],
      record: { purchasedQuantity: 3 },
      answer: null,
    });

    await act(async () => {
      await hook.current.toggleItem('line-1');
    });
    await act(async () => {
      await hook.current.toggleItem('line-1');
    });

    expect(recordOf('line-1')).toMatchObject({
      isPurchased: true,
      movedToPantryAt: null,
      // Not this write's to discard.
      purchasedQuantity: 3,
    });
  });
});
