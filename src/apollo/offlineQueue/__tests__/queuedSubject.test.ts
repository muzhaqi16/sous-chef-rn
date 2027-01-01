import {
  deletesItsSubject,
  queuedSubject,
  subjectTypeOf,
  supersedesChanges,
  withoutSubjects,
} from '../queuedSubject';
import type {
  PantryItem,
  ShoppingListItem,
} from '#graphql/generated/schemaTypes';
import {
  AddRecipeToFavoritesDocument,
  ForkRecipeDocument,
  RemoveRecipeFromFavoritesDocument,
  UpdateFavoriteRecipeDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  AddItemToShoppingListDocument,
  CompleteShoppingListDocument,
  MoveShoppingItemToPantryDocument,
  RemoveItemFromShoppingListDocument,
  BulkRemoveItemsFromShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  AddDietaryRestrictionDocument,
  BulkUpdateDietaryRestrictionsDocument,
  RemoveDietaryRestrictionDocument,
  UpdateDietaryProfileDocument,
} from '#operations/user/user.generated';
import { AddBrandToListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { CreateMealPlanDocument } from '#features/mealPlan/graphql/mealPlan.generated';
import { CreateMealTemplateItemDocument } from '#features/mealPlan/graphql/mealTemplate.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import {
  ConvertExpiredPantryItemToWasteDocument,
  CreatePantryItemDocument,
  CreatePantryItemUsageDocument,
  DeletePantryItemDocument,
  UpdatePantryItemQuantityDocument,
  WastePantryItemBatchDocument,
} from '#features/pantry/graphql/pantry.generated';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';

describe('queuedSubject', () => {
  it('reads a receipt check-in as minting the stacks its stocked lines add', () => {
    expect(
      queuedSubject({
        mutation: CreateReceiptCheckInDocument,
        variables: {
          input: {
            id: 'checkin-1',
            pantryId: 'pantry-1',
            lines: [
              { clientId: '0', purchaseId: 'pur-0', pantryItemId: 'pi-0' },
              { clientId: '1', purchaseId: 'pur-1', stock: false },
              { clientId: '2', purchaseId: 'pur-2', pantryItemId: 'pi-2' },
            ],
          },
        },
      }),
    ).toEqual({
      subjectIds: ['pi-0', 'pi-2'],
      sourceIds: ['checkin-1'],
      mintedIds: ['pi-0', 'pi-2'],
    });
  });

  // So a queued check shows each stack it answers for as waiting to sync.
  it('reads a stock check as answering for every stack it names, minting none', () => {
    expect(
      queuedSubject({
        mutation: RecordPantryStockCheckDocument,
        variables: {
          today: '2026-11-15',
          input: {
            pantryId: 'pantry-1',
            checkedAt: '2026-11-15T12:00:00.000Z',
            entries: [
              {
                pantryItemId: 'pi-1',
                answer: 'STILL_HAVE',
                expectedVersion: 3,
              },
              { pantryItemId: 'pi-2', answer: 'USED_UP', expectedVersion: 5 },
            ],
          },
        },
      }),
    ).toMatchObject({ subjectIds: ['pi-1', 'pi-2'], mintedIds: [] });
  });

  // A clear names its rows by id alone.
  it('reads a clear of several rows as removing each one it names', () => {
    expect(
      queuedSubject({
        mutation: BulkRemoveItemsFromShoppingListDocument,
        variables: {
          input: { shoppingListId: 'list-1', ids: ['sli-1', 'sli-2'] },
        },
      }),
    ).toMatchObject({ subjectIds: ['sli-1', 'sli-2'], mintedIds: [] });
  });

  // Each change is under the choice it states, and only a new one is minted.
  it('reads a save of several restrictions as changing each, minting the new ones', () => {
    expect(
      queuedSubject({
        mutation: BulkUpdateDietaryRestrictionsDocument,
        variables: {
          input: {
            restrictionChanges: [
              { newRestriction: { id: 'r-new', severity: 'ALLERGY' } },
              { severityChange: { id: 'r-milder', severity: 'PREFERENCE' } },
              { removal: { id: 'r-gone' } },
            ],
          },
        },
      }),
    ).toEqual({
      subjectIds: ['r-new', 'r-milder', 'r-gone'],
      sourceIds: [],
      mintedIds: ['r-new'],
    });
  });

  it('reads a fork as creating the new recipe and deriving from the source', () => {
    expect(
      queuedSubject({
        mutation: ForkRecipeDocument,
        variables: { input: { id: 'recipe-src', newRecipeId: 'recipe-fork' } },
      }),
    ).toEqual({
      subjectIds: ['recipe-fork'],
      sourceIds: ['recipe-src'],
      mintedIds: ['recipe-fork'],
    });
  });

  it.each([
    [
      'a shopping line edit or tick names the line',
      UpdateShoppingListItemDocument,
      { id: 'row-1', version: 2, purchaseTracking: { isPurchased: true } },
      ['row-1'],
      [],
    ],
    [
      'a quantity update names the pantry item',
      UpdatePantryItemQuantityDocument,
      { id: 'pi-1', quantity: '2' },
      ['pi-1'],
      [],
    ],
    [
      'a batch add names every row it mints',
      AddItemToShoppingListDocument,
      { shoppingListId: 'list-1', items: [{ id: 'row-a' }, { id: 'row-b' }] },
      ['row-a', 'row-b'],
      ['row-a', 'row-b'],
    ],
    [
      'a use names the stack it draws on, minting none',
      CreatePantryItemUsageDocument,
      { pantryItemId: 'pi-2', amount: { quantity: 1 } },
      ['pi-2'],
      [],
    ],
    [
      'an expired-stock discard names the stack',
      ConvertExpiredPantryItemToWasteDocument,
      { id: 'pi-3' },
      ['pi-3'],
      [],
    ],
    [
      'opening a package names the batch',
      OpenPantryItemBatchDocument,
      { batchId: 'batch-1', version: 1 },
      ['batch-1'],
      [],
    ],
    [
      'wasting a package names the batch',
      WastePantryItemBatchDocument,
      { batchId: 'batch-2', version: 1 },
      ['batch-2'],
      [],
    ],
    [
      'unsaving a recipe names the recipe',
      RemoveRecipeFromFavoritesDocument,
      { recipeId: 'recipe-1' },
      ['recipe-1'],
      [],
    ],
    [
      'an entity input names itself by id',
      DeletePantryItemDocument,
      { id: 'pi-9' },
      ['pi-9'],
      [],
    ],
  ])('%s', (_label, mutation, input, expected, minted) => {
    expect(queuedSubject({ mutation, variables: { input } })).toEqual({
      subjectIds: expected,
      sourceIds: [],
      mintedIds: minted,
    });
  });

  it('reads a move to the pantry as minting its stack, derived from the line', () => {
    expect(
      queuedSubject({
        mutation: MoveShoppingItemToPantryDocument,
        variables: { input: { id: 'row-1', pantryItemId: 'pi-new' } },
      }),
    ).toEqual({
      subjectIds: ['pi-new'],
      sourceIds: ['row-1'],
      mintedIds: ['pi-new'],
    });
  });

  it('never takes a parent reference as the subject', () => {
    expect(
      queuedSubject({
        mutation: AddItemToShoppingListDocument,
        variables: { input: { shoppingListId: 'list-1', items: [] } },
      }).subjectIds,
    ).toEqual([]);
  });

  it('gives a saved-recipe edit no subject, so its refusal never evicts the recipe it names', () => {
    expect(
      queuedSubject({
        mutation: UpdateFavoriteRecipeDocument,
        variables: { input: { recipeId: 'recipe-1', notes: 'less salt' } },
      }),
    ).toEqual({ subjectIds: [], sourceIds: [], mintedIds: [] });
  });

  // The field names are typed against codegen; the input-type names are keys
  // the typechecker cannot see. A misspelt one never matches and falls to `id`.
  it('gives an input with no subject field no subject', () => {
    expect(
      queuedSubject({
        mutation: UpdateDietaryProfileDocument,
        variables: { input: { cooksFor: 3 } },
      }),
    ).toEqual({ subjectIds: [], sourceIds: [], mintedIds: [] });
  });
});

describe('which subjects the server has never seen', () => {
  // `unconfirmedCreates` and the connection merges ask "does the server have
  // this row yet?". A pending usage or quantity change names a row it owns.
  it('does not count a row a pending quantity change names', () => {
    const subject = queuedSubject({
      mutation: UpdatePantryItemQuantityDocument,
      variables: { input: { id: 'pi-owned', quantity: 2 } },
    });
    expect(subject.subjectIds).toEqual(['pi-owned']);
    expect(subject.mintedIds).toEqual([]);
  });

  it('counts the id a create minted', () => {
    const subject = queuedSubject({
      mutation: CreatePantryItemDocument,
      variables: { input: { id: 'pi-new', itemName: 'Oats' } },
    });
    expect(subject.mintedIds).toEqual(['pi-new']);
  });

  it('counts the saved-recipe id a favourite minted', () => {
    const subject = queuedSubject({
      mutation: AddRecipeToFavoritesDocument,
      variables: { input: { id: 'saved-new', recipeId: 'recipe-1' } },
    });
    expect(subject.mintedIds).toEqual(['saved-new']);
  });

  it.each([
    ['AddBrandToList', AddBrandToListDocument],
    ['AddDietaryRestriction', AddDietaryRestrictionDocument],
    ['CreateMealTemplateItem', CreateMealTemplateItemDocument],
  ])('counts the id %s minted', (_name, mutation) => {
    const subject = queuedSubject({
      mutation,
      variables: { input: { id: 'row-new' } },
    });
    expect(subject.mintedIds).toEqual(['row-new']);
  });

  it('counts the meals a copied plan makes, which its input names nowhere', () => {
    const { subjectIds, mintedIds } = queuedSubject({
      mutation: CreateMealPlanDocument,
      variables: { input: { id: 'plan-new', copyMealsFrom: {} } },
      pendingWrite: {
        inputs: { copied: { sourceId: 'plan-1', meals: [{ id: 'mpi-new' }] } },
      },
    });
    expect(subjectIds).toEqual(['plan-new']);
    expect(mintedIds).toEqual(['plan-new', 'mpi-new']);
  });

  it('does not count the row an update names', () => {
    const subject = queuedSubject({
      mutation: DeletePantryItemDocument,
      variables: { input: { id: 'pi-owned' } },
    });
    expect(subject.mintedIds).toEqual([]);
  });
});

describe('subjectTypeOf', () => {
  const PANTRY_ITEM: NonNullable<PantryItem['__typename']> = 'PantryItem';
  const LINE: NonNullable<ShoppingListItem['__typename']> = 'ShoppingListItem';

  it.each([
    ['a create', CreatePantryItemDocument, PANTRY_ITEM],
    ['a removal', DeletePantryItemDocument, PANTRY_ITEM],
    ['an update', UpdateShoppingListItemDocument, LINE],
  ])('reads the type %s writes off its input', (_label, mutation, expected) => {
    expect(subjectTypeOf({ mutation })).toBe(expected);
  });

  it.each([
    ['a subject its descriptor states', UpdatePantryItemQuantityDocument],
    ['a batch of rows', AddItemToShoppingListDocument],
    ['an input named by no entity verb', CompleteShoppingListDocument],
  ])('names no type for %s', (_label, mutation) => {
    expect(subjectTypeOf({ mutation })).toBeNull();
  });
});

describe('deletesItsSubject', () => {
  it.each([
    ['a Delete input', DeletePantryItemDocument, true],
    [
      'a line removal its descriptor calls a deletion',
      RemoveItemFromShoppingListDocument,
      true,
    ],
    ['an update', UpdateShoppingListItemDocument, false],
  ])('reads %s', (_label, mutation, expected) => {
    expect(deletesItsSubject({ mutation })).toBe(expected);
  });

  it('keeps the unsent writes before a removal that states what they left', () => {
    const removal = { mutation: RemoveDietaryRestrictionDocument };
    expect(deletesItsSubject(removal)).toBe(true);
    expect(supersedesChanges(removal)).toBe(false);
    expect(supersedesChanges({ mutation: DeletePantryItemDocument })).toBe(
      true,
    );
  });
});

describe('a write without some of its rows', () => {
  const clear = (ids: string[]) => ({
    mutation: BulkRemoveItemsFromShoppingListDocument,
    variables: { input: { shoppingListId: 'list-1', ids } },
  });

  it('keeps the rows a list names that are not dropped', () => {
    expect(
      withoutSubjects(clear(['sli-1', 'sli-2']), new Set(['sli-1'])),
    ).toEqual({ input: { shoppingListId: 'list-1', ids: ['sli-2'] } });
  });

  it('keeps the changes a list states of rows not dropped', () => {
    const kept = { severityChange: { id: 'r-kept', severity: 'ALLERGY' } };
    expect(
      withoutSubjects(
        {
          mutation: BulkUpdateDietaryRestrictionsDocument,
          variables: {
            input: {
              restrictionChanges: [{ removal: { id: 'r-dropped' } }, kept],
            },
          },
        },
        new Set(['r-dropped']),
      ),
    ).toEqual({ input: { restrictionChanges: [kept] } });
  });

  it('is gone once it names no row left', () => {
    expect(
      withoutSubjects(clear(['sli-1']), new Set(['sli-1'])),
    ).toBeUndefined();
  });

  it('is the write as it was when it names none of them', () => {
    const write = clear(['sli-1']);
    expect(withoutSubjects(write, new Set(['sli-9']))).toBe(write.variables);
  });
});
