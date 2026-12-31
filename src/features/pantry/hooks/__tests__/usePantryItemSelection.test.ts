import { act } from '@testing-library/react-native';
import {
  addsAnswered,
  aPantry,
  aPantryItem,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  BulkCreatePantryItemsDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { isRecord } from '#utils/isRecord';
import { usePantryItemSelection } from '../usePantryItemSelection';

/** Pantry p1, holding the eggs stack `pi-1` of the catalog item `item`. */
const holdingEggs = (item = 'cat-eggs', version = 1) =>
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({ id: 'pi-1', name: 'Eggs', version, item: { id: item } }),
    ],
  });

const adding = (name: string) => ({
  name,
  stack: {
    item: { id: `cat-${name.toLowerCase()}` },
    amount: { measured: { quantity: 1 } },
  },
});

const selectionOver = (server: EdgeServer) =>
  renderHookOnDevice(() => usePantryItemSelection('p1'), {
    seed: [holdingEggs()],
    link: server.link,
  });

const catalogIds = (selection: { existingCatalogIds: Set<string> }) =>
  [...selection.existingCatalogIds].sort();

describe('usePantryItemSelection', () => {
  it('indexes the held pantry, and follows a stack relinked to another item', () => {
    const { result } = selectionOver(new EdgeServer());
    expect(result.current.hasLoaded).toBe(true);
    expect(catalogIds(result.current)).toEqual(['cat-eggs']);

    act(() => seedDevice(holdingEggs('cat-milk', 2)));

    expect(catalogIds(result.current)).toEqual(['cat-milk']);
    expect(result.current.existingItemMap.get('cat-milk')).toBe('pi-1');
  });

  it('holds the queued adds, and sends them to the pantry in one request', async () => {
    const server = new EdgeServer().answers(BulkCreatePantryItemsDocument, {
      bulkCreatePantryItems: null,
    });
    const { result } = selectionOver(server);

    let outcomes: unknown;
    await act(async () => {
      outcomes = await result.current.addItems([
        adding('Milk'),
        adding('Rice'),
      ]);
    });

    expect(outcomes).toEqual([{ status: 'added' }, { status: 'added' }]);
    expect(catalogIds(result.current)).toEqual([
      'cat-eggs',
      'cat-milk',
      'cat-rice',
    ]);
    // One with no unit named: one package, in the item's own unit.
    const onePackage = {
      stockAmount: { packages: { count: 1 } },
      pantryId: 'p1',
    };
    expect(server.requestsFor(BulkCreatePantryItemsDocument)).toMatchObject([
      {
        input: {
          items: [
            { item: { id: 'cat-milk' }, ...onePackage },
            { item: { id: 'cat-rice' }, ...onePackage },
          ],
        },
      },
    ]);
  });

  it('withdraws the add the server refuses, and keeps the rest', async () => {
    const server = new EdgeServer().answersFrom(
      BulkCreatePantryItemsDocument,
      ({ input }) =>
        addsAnswered(input, ({ item }) =>
          isRecord(item) && item.id === 'cat-milk'
            ? { code: 'VALIDATION_FAILED', path: 'item.id' }
            : null,
        ),
    );
    const { result } = selectionOver(server);

    let outcomes: unknown;
    await act(async () => {
      outcomes = await result.current.addItems([
        adding('Milk'),
        adding('Rice'),
      ]);
    });

    expect(outcomes).toMatchObject([
      { status: 'rejected', field: 'itemId' },
      { status: 'added' },
    ]);
    expect(catalogIds(result.current)).toEqual(['cat-eggs', 'cat-rice']);
  });

  it('drops a removed stack at once and keeps the removal while queued', async () => {
    const server = new EdgeServer().answers(DeletePantryItemDocument, {
      deletePantryItem: null,
    });
    const { result } = selectionOver(server);

    await act(async () => {
      await result.current.removeItems(['pi-1']);
    });

    expect(server.requestsFor(DeletePantryItemDocument)).toEqual([
      { input: expect.objectContaining({ id: 'pi-1' }) },
    ]);
    expect(catalogIds(result.current)).toEqual([]);
  });

  it('shows the stack again when the server refuses its removal', async () => {
    const server = new EdgeServer().answers(DeletePantryItemDocument, {
      deletePantryItem: { __typename: 'ForbiddenError', code: 'FORBIDDEN' },
    });
    const { result } = selectionOver(server);

    await act(async () => {
      await result.current.removeItems(['pi-1']);
    });

    expect(catalogIds(result.current)).toEqual(['cat-eggs']);
  });
});
