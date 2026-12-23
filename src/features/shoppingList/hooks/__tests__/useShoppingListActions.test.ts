import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { BulkRemoveItemsFromShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { translateIn } from '#i18n';
import { requirePlatform } from '#platform/install';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { useShoppingListActions } from '../useShoppingListActions';

const t = translateIn('shoppingList');

/** Milk to buy and oats bought. */
const groceries = aShoppingList({
  id: 'list-1',
  lines: [
    aListLine({ id: 'line-1', name: 'Milk' }),
    aListLine({ id: 'line-9', name: 'Oats', bought: true }),
  ],
});

interface Writes {
  toggleItem?: (itemId: string) => Promise<unknown>;
  removeItem?: (itemId: string) => Promise<boolean>;
}

/** The list's actions. */
function onList(
  server: EdgeServer,
  {
    toggleItem = jest.fn().mockResolvedValue(true),
    removeItem = jest.fn().mockResolvedValue(true),
  }: Writes = {},
) {
  return renderHookOnDevice(
    () =>
      useShoppingListActions({
        currentListId: 'list-1',
        toggleItem,
        removeItem,
      }),
    { seed: [groceries], link: server.link },
  ).result;
}

let selection: jest.SpyInstance;
let warning: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  selection = jest.spyOn(requirePlatform('haptics'), 'selection');
  warning = jest.spyOn(requirePlatform('haptics'), 'warning');
});

afterEach(() => {
  selection.mockRestore();
  warning.mockRestore();
});

describe('feedback', () => {
  it('gives a selection when a line is ticked, and a warning when one is removed', async () => {
    const actions = onList(new EdgeServer());

    await act(async () => {
      await actions.current.handleTogglePurchase('line-1');
    });
    expect(selection).toHaveBeenCalledTimes(1);
    expect(warning).not.toHaveBeenCalled();

    await act(async () => {
      await actions.current.handleDeleteItem('line-1');
    });
    expect(warning).toHaveBeenCalledTimes(1);
    expect(selection).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a tick', 'handleTogglePurchase', 'toggleItem', 'toasts.itemToggleFailed'],
    ['a removal', 'handleDeleteItem', 'removeItem', 'errors.deleteItemFailed'],
  ] as const)(
    'says %s that threw did not happen',
    async (_, handler, write, message) => {
      const actions = onList(new EdgeServer(), {
        [write]: jest.fn().mockRejectedValue(new Error('offline')),
      });

      await act(async () => {
        await actions.current[handler]('line-1');
      });

      expect(toastService.error).toHaveBeenCalledWith(t(message));
    },
  );

  it.each([
    [false, 0],
    [true, 1],
  ])('counts a removal that stands (%s) as done', async (stands, successes) => {
    const actions = onList(new EdgeServer(), {
      removeItem: jest.fn().mockResolvedValue(stands),
    });

    await act(async () => {
      await actions.current.handleDeleteItem('line-1');
    });

    expect(
      jest
        .mocked(Telemetry.trackEvent)
        .mock.calls.filter(([event]) => event === 'delete_item_success'),
    ).toHaveLength(successes);
  });
});

describe('a clear', () => {
  it('sends the lines it is given, with a warning', async () => {
    const server = new EdgeServer().holds(
      BulkRemoveItemsFromShoppingListDocument,
    );
    const actions = onList(server);

    act(() => {
      void actions.current.handleClearLines(['line-9']);
    });
    await server.requested(BulkRemoveItemsFromShoppingListDocument);

    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toMatchObject([{ input: { shoppingListId: 'list-1', ids: ['line-9'] } }]);
    expect(warning).toHaveBeenCalledTimes(1);
  });

  it('of no lines sends nothing and gives no feedback', async () => {
    const server = new EdgeServer();
    const actions = onList(server);

    await act(async () => {
      await actions.current.handleClearLines([]);
    });

    expect(server.received).toEqual([]);
    expect(warning).not.toHaveBeenCalled();
  });

  // The second would wait for the first's answer, then send the same lines.
  it('pressed again while the first is sent sends nothing more', async () => {
    const server = new EdgeServer().answers(
      BulkRemoveItemsFromShoppingListDocument,
      {
        bulkRemoveItemsFromShoppingList: {
          __typename: 'BulkRemoveItemsFromShoppingListPayload',
          shoppingList: null,
        },
      },
    );
    const actions = onList(server);

    const clear = () => actions.current.handleClearLines(['line-9']);
    await act(async () => {
      await Promise.all([clear(), clear()]);
    });

    expect(
      server.requestsFor(BulkRemoveItemsFromShoppingListDocument),
    ).toHaveLength(1);
  });
});
