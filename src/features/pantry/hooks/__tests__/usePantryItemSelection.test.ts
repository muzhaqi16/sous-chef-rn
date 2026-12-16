import { act } from '@testing-library/react-native';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  CreatePantryItemDocument,
  DeletePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryItemSelection } from '../usePantryItemSelection';

/** Pantry p1, holding the eggs stack `pi-1` of the catalog item `item`. */
const holdingEggs = (item = 'cat-eggs', version = 1) =>
  aPantry({
    id: 'p1',
    items: [
      aPantryItem({ id: 'pi-1', name: 'Eggs', version, item: { id: item } }),
    ],
  });

const MILK = {
  item: { id: 'cat-milk' },
  amount: { measured: { quantity: 1 } },
};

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

  it('holds a queued add, and sends it to the pantry', async () => {
    const server = new EdgeServer().answers(CreatePantryItemDocument, {
      createPantryItem: null,
    });
    const { result } = selectionOver(server);

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.addItem('Milk', MILK);
    });

    expect(outcome).toEqual({ status: 'added' });
    expect(catalogIds(result.current)).toEqual(['cat-eggs', 'cat-milk']);
    expect(server.requestsFor(CreatePantryItemDocument)).toEqual([
      {
        input: expect.objectContaining({
          item: { id: 'cat-milk' },
          // One with no unit named: one package, in the item's own unit.
          stockAmount: { packages: { count: 1 } },
          pantryId: 'p1',
        }),
      },
    ]);
  });

  it('withdraws an add the server refuses', async () => {
    const server = new EdgeServer().answers(CreatePantryItemDocument, {
      createPantryItem: {
        __typename: 'ValidationError',
        code: 'VALIDATION_FAILED',
        issues: [{ path: 'item.id' }],
      },
    });
    const { result } = selectionOver(server);

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.addItem('Milk', MILK);
    });

    expect(outcome).toMatchObject({ status: 'rejected' });
    expect(catalogIds(result.current)).toEqual(['cat-eggs']);
  });

  it('drops a removed stack at once and keeps the removal while queued', async () => {
    const server = new EdgeServer().answers(DeletePantryItemDocument, {
      deletePantryItem: null,
    });
    const { result } = selectionOver(server);

    await act(async () => {
      await result.current.removeItem('pi-1');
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
      await result.current.removeItem('pi-1');
    });

    expect(catalogIds(result.current)).toEqual(['cat-eggs']);
  });
});
