import { act, renderHook } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { theUnits, unitIdOf } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  useLineDetail,
  useShoppingList,
} from '#entities/shoppingList/shoppingListData';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import { isRecord } from '#utils/isRecord';
import { usePaginatedShoppingItems } from '../../usePaginatedShoppingItems';
import { useAddShoppingItem } from '../useAddShoppingItem';

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

/** The add for `listId`, and the lines `list-1` shows to buy. */
function onList(server: EdgeServer, listId: string | null = 'list-1') {
  return renderHookOnDevice(
    () => ({
      ...useAddShoppingItem({ listId }),
      toBuy: usePaginatedShoppingItems({ listId: 'list-1' }).state.unpurchased
        .items,
    }),
    { seed: [aShoppingList({ id: 'list-1' })], link: server.link },
  ).result;
}

/** The lines the server was sent, oldest first. */
const sentLines = (server: EdgeServer) =>
  server
    .requestsFor(AddItemToShoppingListDocument)
    .flatMap(({ input }) =>
      isRecord(input) && Array.isArray(input.items) ? input.items : [],
    );

/** Adds `input` while the server holds the request, so the line is in flight. */
async function addInFlight(
  input: Parameters<ReturnType<typeof useAddShoppingItem>['addItem']>[0],
) {
  const server = new EdgeServer().holds(AddItemToShoppingListDocument);
  const list = onList(server);
  act(() => {
    void list.current.addItem(input);
  });
  await server.receives(AddItemToShoppingListDocument);
  return { server, list };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
});

describe('useAddShoppingItem', () => {
  it('shows the typed name at once, sent under ids the device minted', async () => {
    const { server, list } = await addInFlight({
      itemName: 'Oat milk',
      quantity: 1,
    });

    const [line] = list.current.toBuy;
    expect(line?.itemName).toBe('Oat milk');
    // Matches the server id validator (cuid2 or legacy cuid v1 / 24-char hex).
    expect(line?.id).toMatch(/^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/);
    expect(sentLines(server)).toEqual([
      expect.objectContaining({
        id: line?.id,
        item: { inline: { id: line?.item?.id, name: 'Oat milk' } },
      }),
    ]);
  });

  it('shows the fraction the form typed, not its leading number', async () => {
    const { list } = await addInFlight({
      itemName: 'Flour',
      quantityInput: '1 1/2',
    });

    expect(list.current.toBuy).toEqual([
      expect.objectContaining({ quantity: 1.5, quantityInput: '1 1/2' }),
    ]);
  });

  it('shows every detail the form stated, and prices the list in its currency', async () => {
    const { server, list } = await addInFlight({
      itemName: 'Beans',
      quantityInput: '2',
      brandName: 'Goya',
      netWeight: 500,
      netWeightUnitId: unitIdOf('g'),
      estimatedPrice: '3.20',
      priority: 2,
      preferredStoreId: 'store-1',
      preferredStoreName: 'Costco',
    });

    act(() => seedDevice(theUnits('g')));
    const [line] = list.current.toBuy;
    const { result: shown } = renderHook(() => ({
      line: useLineDetail(line?.id ?? null),
      list: useShoppingList('list-1'),
    }));
    expect(shown.current.line).toMatchObject({
      brand: { name: 'Goya' },
      netWeight: 500,
      netWeightUnit: { id: unitIdOf('g') },
      estimatedPrice: { amount: 3.2, currencyCode: 'USD' },
      priority: 2,
      preferredStore: { id: 'store-1', name: 'Costco' },
    });
    expect(shown.current.list?.currencyCode).toBe('USD');
    expect(sentLines(server)).toHaveLength(1);
  });

  it('sends a comma-device quantity as API text', async () => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');

    const { server } = await addInFlight({
      itemName: 'Flour',
      quantityInput: '2,2',
    });

    expect(sentLines(server)).toEqual([
      expect.objectContaining({
        quantity: { value: '2.2', unit: { symbol: 'pc' } },
      }),
    ]);
  });

  it('counts a queued add as added, so quick-add does not call it a failure', async () => {
    // The offline queue answers a write it takes with its payload null.
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: null,
    });
    const list = onList(server);

    let added: boolean | undefined;
    await act(async () => {
      added = await list.current.addItem({ itemName: 'Milk' });
    });

    expect(added).toBe(true);
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(list.current.toBuy).toEqual([
      expect.objectContaining({ itemName: 'Milk' }),
    ]);
  });

  it('takes back and reports a refused add', async () => {
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
      },
    });
    const list = onList(server);

    let added: boolean | undefined;
    await act(async () => {
      added = await list.current.addItem({ itemName: 'Milk' });
    });

    expect(added).toBe(false);
    expect(alertService.alert).toHaveBeenCalledTimes(1);
    expect(list.current.toBuy).toEqual([]);
  });

  it('sends nothing with no list', async () => {
    const server = new EdgeServer();
    const list = onList(server, null);

    let added: boolean | undefined;
    await act(async () => {
      added = await list.current.addItem({ itemName: 'Milk' });
    });

    expect(added).toBe(false);
    expect(sentLines(server)).toEqual([]);
    expect(list.current.toBuy).toEqual([]);
  });
});
