import { act } from '@testing-library/react-native';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { DeletePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { alertService } from '#services/alertService';
import { usePantryItemMutations } from '../usePantryItemMutations';

beforeEach(() => {
  jest.clearAllMocks();
});

/** Two stacks in the pantry, the ids the device shows, and the removal. */
const removalOver = (
  server: EdgeServer,
  pantryId?: string,
  items: PantryItemSeed[] = [
    aPantryItem({ id: 'item-1' }),
    aPantryItem({ id: 'item-2' }),
  ],
) =>
  renderHookOnDevice(
    () => ({
      shown: usePantryItemsIn('pantry-1')?.map(({ id }) => id),
      write: usePantryItemMutations({ pantryId }),
    }),
    {
      seed: [aPantry({ id: 'pantry-1', items })],
      link: server.link,
    },
  );

const remove = async (result: ReturnType<typeof removalOver>['result']) => {
  let gone: boolean | undefined;
  await act(async () => {
    gone = await result.current.write.removeItem('item-1');
  });
  return gone;
};

describe('usePantryItemMutations', () => {
  it('asks nothing with no pantry', async () => {
    const server = new EdgeServer();
    const { result } = removalOver(server);

    expect(await remove(result)).toBe(false);

    expect(server.received).toEqual([]);
    expect(result.current.shown).toEqual(['item-1', 'item-2']);
  });

  // Another member removing it first leaves the outcome asked for.
  it.each([
    ['removed', { pantryItem: { id: 'item-1' } }],
    ['already gone on another device', { converged: true }],
  ])('takes the stack away once it is %s', async (_, payload) => {
    const server = new EdgeServer().answers(DeletePantryItemDocument, {
      deletePantryItem: { __typename: 'DeletePantryItemPayload', ...payload },
    });
    const { result } = removalOver(server, 'pantry-1');

    expect(await remove(result)).toBe(true);

    expect(result.current.shown).toEqual(['item-2']);
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: expect.objectContaining({ id: 'item-1' }) },
    ]);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  /** A brand of oat milk. */
  const oats = (id: string, quantity: number) =>
    aPantryItem({
      id,
      quantity,
      foodId: 'food-oat',
      coveredFoodIds: ['food-oat'],
    });
  it.each([
    [
      'every brand of a finished food, the one asked for last',
      [oats('item-1', 0), oats('item-2', 0), oats('item-3', 0)],
      ['item-2', 'item-3', 'item-1'],
    ],
    [
      'only a finished brand of a food another still holds',
      [oats('item-1', 0), oats('item-2', 0), oats('item-3', 1)],
      ['item-1'],
    ],
    [
      'only the brand asked for while it holds some',
      [oats('item-1', 1), oats('item-2', 0)],
      ['item-1'],
    ],
  ])('takes away %s', async (_, items, deleted) => {
    const server = new EdgeServer();
    const { result } = removalOver(server, 'pantry-1', items);

    act(() => {
      void result.current.write.removeItem('item-1');
    });
    await server.receives(DeletePantryItemDocument, deleted.length);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual(
      deleted.map(id => ({ input: { id } })),
    );
    expect(result.current.shown).toEqual(
      items.map(({ id }) => id).filter(id => !deleted.includes(id)),
    );
  });

  it('counts a stack the server no longer has as removed, saying nothing', async () => {
    const server = new EdgeServer().answers(DeletePantryItemDocument, {
      deletePantryItem: { __typename: 'NotFoundError', code: 'NOT_FOUND' },
    });
    const { result } = removalOver(server, 'pantry-1');

    expect(await remove(result)).toBe(true);

    expect(result.current.shown).toEqual(['item-2']);
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('says the removal failed when the server refuses it', async () => {
    const server = new EdgeServer().answers(DeletePantryItemDocument, {
      deletePantryItem: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const { result } = removalOver(server, 'pantry-1');

    expect(await remove(result)).toBe(false);
  });
});
