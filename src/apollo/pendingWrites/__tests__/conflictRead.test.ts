import { deviceClient } from '#/test-utils/builders/deviceClient';
import { aRefusal, EdgeServer } from '#/test-utils/builders/edgeServer';
import { RecipeForConflictDocument } from '#features/recipes/offline/recipeConflict.generated';
import { updateShoppingListItemWrite } from '#features/shoppingList/offline/localWrites';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import type { ConflictRow } from '../types';
import { conflictOutcome, readServerRow } from '../conflictRead';

describe('readServerRow', () => {
  const RECIPE: ConflictRow = {
    typename: 'Recipe',
    query: RecipeForConflictDocument,
  };

  it('hands over the row the server answers with', async () => {
    const server = new EdgeServer().answers(RecipeForConflictDocument, {
      recipe: { id: 'r1', version: 4 },
    });

    expect(
      await readServerRow(deviceClient({ server }), RECIPE, 'r1'),
    ).toMatchObject({ id: 'r1', version: 4 });
  });

  it('hands over no row answered beside a failure', async () => {
    const server = new EdgeServer().answers(
      RecipeForConflictDocument,
      { recipe: { id: 'r1', version: 4 } },
      { errors: [aRefusal(TopLevelErrorCode.InternalServerError)] },
    );

    expect(
      await readServerRow(deviceClient({ server }), RECIPE, 'r1'),
    ).toBeUndefined();
  });
});

describe('conflictOutcome', () => {
  it('reads every changed field holding what was sent as landed', () => {
    expect(
      conflictOutcome(
        { notes: 'mine', quantity: 2 },
        { notes: 'old', quantity: 1 },
        { notes: 'mine', quantity: 2, itemName: 'moved on' },
      ),
    ).toBe('landed');
  });

  it('merges when no field the write changed has moved', () => {
    expect(
      conflictOutcome(
        { notes: 'mine' },
        { notes: 'old' },
        { notes: 'old', itemName: 'moved on' },
      ),
    ).toBe('merge');
  });

  it('merges when one field landed and the other has not moved', () => {
    expect(
      conflictOutcome(
        { notes: 'mine', quantity: 2 },
        { notes: 'old', quantity: 1 },
        { notes: 'mine', quantity: 1 },
      ),
    ).toBe('merge');
  });

  it('clashes when a field holds neither side', () => {
    expect(
      conflictOutcome({ notes: 'mine' }, { notes: 'old' }, { notes: 'theirs' }),
    ).toBe('clash');
  });

  it('clashes with no baseline, unless it landed', () => {
    expect(
      conflictOutcome({ notes: 'mine' }, undefined, { notes: 'old' }),
    ).toBe('clash');
    expect(
      conflictOutcome({ notes: 'mine' }, undefined, { notes: 'mine' }),
    ).toBe('landed');
  });

  it('clashes on a field the row does not state', () => {
    expect(conflictOutcome({ nope: 1 }, { nope: 1 }, { notes: 'x' })).toBe(
      'clash',
    );
  });

  it('clashes when nothing can be compared', () => {
    expect(
      conflictOutcome(
        { updatedAt: 'now' },
        {},
        { notes: 'x', updatedAt: 'now' },
      ),
    ).toBe('clash');
  });

  it('skips what the device stamps or the server restates', () => {
    expect(
      conflictOutcome(
        { quantity: 2, quantityInput: '2', updatedAt: 'now' },
        { quantity: 1 },
        { quantity: 2, quantityInput: '2.000', updatedAt: 'earlier' },
      ),
    ).toBe('landed');
  });

  it('compares a nested record by id, whatever else it carries', () => {
    expect(
      conflictOutcome(
        { brand: { __typename: 'Brand', id: 'b1', name: 'Typed' } },
        { brand: null },
        { brand: { __typename: 'Brand', id: 'b1', version: 2 } },
      ),
    ).toBe('landed');
  });

  it('compares a record with no id by what the write set', () => {
    expect(
      conflictOutcome(
        { storeInfo: { preferredStore: { id: 's1' } } },
        {},
        {
          storeInfo: {
            __typename: 'ShoppingListItemStoreInfo',
            preferredStore: { __typename: 'Store', id: 's1' },
          },
        },
      ),
    ).toBe('landed');
  });

  it('reads blank, empty and absent as the same', () => {
    expect(conflictOutcome({ notes: '' }, {}, { notes: null })).toBe('landed');
  });

  it('compares a list in order', () => {
    expect(
      conflictOutcome({ tags: ['a', 'b'] }, { tags: [] }, { tags: ['b', 'a'] }),
    ).toBe('clash');
  });
});

describe('the changed fields of a shopping edit', () => {
  it('states a tick in the row’s own shape', () => {
    const changed = updateShoppingListItemWrite.write.conflict?.changed(
      { purchase: { listId: 'list-1', isPurchased: true, now: 'now' } },
      {},
    );

    expect(
      conflictOutcome(
        changed ?? {},
        { purchaseInfo: { isPurchased: false } },
        {
          purchaseInfo: {
            __typename: 'ShoppingListItemPurchaseInfo',
            isPurchased: true,
          },
        },
      ),
    ).toBe('landed');
  });
});
