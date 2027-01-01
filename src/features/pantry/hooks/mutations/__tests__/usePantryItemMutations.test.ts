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
import {
  BulkDeletePantryItemsDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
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
      name: `Oat milk ${id}`,
      quantity,
      foodId: 'food-oat',
    });
  /** Three brands of a finished food. */
  const finished = [oats('item-1', 0), oats('item-2', 0), oats('item-3', 0)];

  it.each([
    [
      'only a finished brand of a food another still holds',
      [oats('item-1', 0), oats('item-2', 0), oats('item-3', 1)],
    ],
    [
      'only the brand asked for while it holds some',
      [oats('item-1', 1), oats('item-2', 0)],
    ],
  ])('takes away %s', async (_, items) => {
    const server = new EdgeServer();
    const { result } = removalOver(server, 'pantry-1', items);

    act(() => {
      void result.current.write.removeItem('item-1');
    });
    await server.receives(DeletePantryItemDocument);

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: { id: 'item-1' } },
    ]);
    expect(result.current.shown).toEqual(
      items.map(({ id }) => id).filter(id => id !== 'item-1'),
    );
  });

  it.each([
    ['takes away every brand of a finished food in one request', null, [], ''],
    [
      'brings back only the brands the server refused, naming them at once',
      ErrorCode.Forbidden,
      ['item-2', 'item-3'],
      'Oat milk item-2, Oat milk item-3',
    ],
    [
      'counts brands the server no longer has as gone',
      ErrorCode.NotFound,
      [],
      '',
    ],
  ])('%s', async (_, code, left, names) => {
    const server = new EdgeServer().answersFrom(
      BulkDeletePantryItemsDocument,
      ({ input }) => ({
        bulkDeletePantryItems: {
          __typename: 'BulkDeletePantryItemsPayload',
          results: input.ids.map((id: string) => {
            const isRefused = code !== null && id !== 'item-1';
            return {
              pantryItemId: id,
              didSucceed: !isRefused,
              failure: isRefused
                ? { code, disposition: ErrorDisposition.Fail, issues: [] }
                : null,
            };
          }),
        },
      }),
    );
    const { result } = removalOver(server, 'pantry-1', finished);

    expect(await remove(result)).toBe(left.length === 0);

    const [asked, ...more] = server.requestsFor(BulkDeletePantryItemsDocument);
    expect(more).toEqual([]);
    expect(asked).toEqual({
      input: { ids: expect.arrayContaining(['item-1', 'item-2', 'item-3']) },
    });
    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([]);
    expect(result.current.shown).toEqual(left);
    const why = t('errors.refusedNamed', { names, why: '' });
    expect(jest.mocked(alertService.alert).mock.calls).toEqual(
      names ? [[expect.any(String), expect.stringContaining(why)]] : [],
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
