'use no memo';

// Mock the fragment matcher JSON before importing the module under test
jest.mock('#graphql/generated/fragmentMatcher.json', () => ({
  possibleTypes: {},
}));

import type { Unmasked } from '@apollo/client/masking';
import type { DeepPartial } from '@apollo/client/utilities';
import {
  AddedContext,
  EntryImageSource,
  Priority,
} from '#graphql/generated/schemaTypes';
import { makeCache } from '../cache';
import { money } from '#/test-utils/fixtures/money';
import {
  ShoppingListItemReadersFragmentDoc,
  type ShoppingListItemReadersFragment,
} from '#graphql/readers/shoppingListItemReaders.generated';
import {
  UseToggleShoppingItem_ItemFragmentDoc,
  type UseToggleShoppingItem_ItemFragment,
} from '#features/shoppingList/hooks/mutations/useToggleShoppingItem.generated';
import {
  AddedShoppingListItemFieldsFragmentDoc,
  type AddedShoppingListItemFieldsFragment,
} from '#features/shoppingList/graphql/shoppingListFragments.generated';
import { seedFragment } from '#/test-utils/apolloMockProvider';

/**
 * A nested object with no type policy is REPLACED on write, not merged
 * field-by-field. `ShoppingListItem.purchaseInfo` is read in full by a line's
 * whole selection (`ShoppingListItemReaders`) and in the `{ isPurchased }` shape by others,
 * such as the toggle's answer. So without the `ShoppingListItemPurchaseInfo`
 * type policy, any of those narrow writes strips four fields off the entity
 * and the whole read goes incomplete.
 *
 * These tests use the real documents and the real `makeCache()`, so they fail
 * the moment the policy is removed.
 */

const ITEM_CACHE_ID = 'ShoppingListItem:si1';

const LEMON = {
  __typename: 'Quantity',
  value: 1,
  unitId: 'unit-pc',
  unit: { __typename: 'Unit', id: 'unit-pc' },
} as const;

const TWO_PIECES = {
  __typename: 'Quantity',
  value: 2,
  unitId: 'unit-pc',
} as const;

const perPiece = (amount: number) =>
  ({
    __typename: 'UnitPrice',
    money: money(amount),
    per: { __typename: 'Quantity', value: 1, unitId: 'unit-pc' },
  } as const);

const ONE_PIECE = {
  __typename: 'QuantityReading',
  value: 1,
  unitId: 'unit-pc',
  symbol: 'pc',
  localizedSymbol: 'pc',
  isDisplayedAsFraction: false,
  type: 'COUNT',
} as const;

const fullItem: DeepPartial<Unmasked<ShoppingListItemReadersFragment>> = {
  __typename: 'ShoppingListItem',
  version: 1,
  brand: null,
  packageSize: null,
  id: 'si1',
  image: null,
  itemName: 'Lemon juice',
  quantity: { ...LEMON, metric: ONE_PIECE, imperial: ONE_PIECE },
  quantityInput: '1',
  unitLabel: 'lemon',
  categoryName: 'Produce',
  notes: null,
  priority: Priority.Low,
  createdAt: '2025-12-19T00:00:00.000Z',
  updatedAt: '2026-08-19T00:00:00.000Z',
  priceEstimate: { __typename: 'PriceEstimate', estimated: perPiece(2.5) },
  storeInfo: {
    __typename: 'ShoppingListItemStoreInfo',
    preferredStore: null,
  },
  purchaseInfo: {
    __typename: 'ShoppingListItemPurchaseInfo',
    movedToPantryAt: null,
    isPurchased: true,
    purchasedAmount: TWO_PIECES,
    purchasedPrice: perPiece(3.5),
    purchasedAt: '2026-08-19T00:00:00.000Z',
    purchasedBy: {
      __typename: 'User',
      id: 'u1',
      displayName: 'Sam',
      profile: {
        __typename: 'UserProfile',
        id: 'profile-1',
        displayName: 'Sam',
        avatar: null,
      },
    },
  },
  sourceInfo: {
    __typename: 'ShoppingListItemSource',
    addedContext: AddedContext.Manual,
    isFromMealPlan: false,
  },
  addedBy: {
    __typename: 'User',
    id: 'u1',
    email: 'sam@example.com',
    displayName: null,
    profile: {
      __typename: 'UserProfile',
      id: 'profile-1',
      displayName: 'Sam',
      avatar: null,
    },
  },
  lastEditedBy: null,
  item: null,
  purchaseHistory: {
    __typename: 'PurchaseHistorySummary',
    wasPreviouslyPurchased: true,
    purchaseCount: 2,
    lastPurchasedAt: '2026-08-19T00:00:00.000Z',
  },
};

/**
 * The shape a list refetch, a subscription push or a toggle response writes.
 *
 * `Unmasked<>` on both fixtures because that is what `cache.writeFragment`
 * takes — the masked type hides a nested fragment's fields behind
 * `$fragmentRefs`, which a literal cannot satisfy.
 */
const narrowItem: Unmasked<UseToggleShoppingItem_ItemFragment> = {
  __typename: 'ShoppingListItem',
  id: 'si1',
  itemName: 'Lemon juice',
  quantity: LEMON,
  quantityInput: '1',
  purchaseInfo: {
    __typename: 'ShoppingListItemPurchaseInfo',
    isPurchased: true,
    movedToPantryAt: null,
  },
  version: 3,
  updatedAt: '2026-08-19T00:01:00.000Z',
  categoryName: 'Produce',
  notes: null,
  unitLabel: 'lemon',
  positionKey: 'a0',
  item: null,
};

function seedFullItem() {
  const cache = makeCache();
  seedFragment(cache, {
    id: ITEM_CACHE_ID,
    fragment: ShoppingListItemReadersFragmentDoc,
    fragmentName: 'ShoppingListItemReaders',
    data: fullItem,
  });
  return cache;
}

function readDetail(cache: ReturnType<typeof makeCache>) {
  // `readFragment` returns null on an incomplete read.
  return cache.readFragment({
    id: ITEM_CACHE_ID,
    fragment: ShoppingListItemReadersFragmentDoc,
    fragmentName: 'ShoppingListItemReaders',
  });
}

describe('nested value objects on ShoppingListItem', () => {
  it('survives a narrow purchaseInfo write', () => {
    const cache = seedFullItem();
    expect(readDetail(cache)).not.toBeNull();

    seedFragment(cache, {
      id: ITEM_CACHE_ID,
      fragment: UseToggleShoppingItem_ItemFragmentDoc,
      fragmentName: 'useToggleShoppingItem_item',
      data: narrowItem,
    });

    const afterNarrowWrite = readDetail(cache);
    // Without the type policy this is null — the read is incomplete because
    // purchasedAmount / purchasedPrice / purchasedAt / purchasedBy were
    // replaced away by a write that only knew about `isPurchased`.
    expect(afterNarrowWrite).not.toBeNull();
    expect(afterNarrowWrite?.purchaseInfo).toMatchObject({
      isPurchased: true,
      purchasedAmount: TWO_PIECES,
      purchasedPrice: perPiece(3.5),
      purchasedAt: '2026-08-19T00:00:00.000Z',
    });
    expect(
      afterNarrowWrite?.purchaseInfo?.purchasedBy?.profile?.displayName,
    ).toBe('Sam');
  });

  it('takes the incoming value for fields the narrow write does carry', () => {
    const cache = seedFullItem();

    seedFragment(cache, {
      id: ITEM_CACHE_ID,
      fragment: UseToggleShoppingItem_ItemFragmentDoc,
      fragmentName: 'useToggleShoppingItem_item',
      data: {
        ...narrowItem,
        purchaseInfo: {
          __typename: 'ShoppingListItemPurchaseInfo',
          isPurchased: false,
          movedToPantryAt: null,
        },
      },
    });

    // Merging preserves siblings; it does not make the object stale. The field
    // the writer actually selected still wins.
    expect(readDetail(cache)?.purchaseInfo?.isPurchased).toBe(false);
  });

  // A quantity has no id: its readings follow from its figure.
  describe("a line's quantity", () => {
    const writeNarrowQuantity = (
      cache: ReturnType<typeof makeCache>,
      value: number,
    ) =>
      seedFragment(cache, {
        id: ITEM_CACHE_ID,
        fragment: UseToggleShoppingItem_ItemFragmentDoc,
        fragmentName: 'useToggleShoppingItem_item',
        data: { ...narrowItem, quantity: { ...LEMON, value } },
      });

    it('keeps its readings through a write of the same figure', () => {
      const cache = seedFullItem();

      writeNarrowQuantity(cache, 1);

      expect(readDetail(cache)?.quantity).toMatchObject({
        value: 1,
        metric: ONE_PIECE,
        imperial: ONE_PIECE,
      });
    });

    it('keeps no reading of a figure a write changed', () => {
      const cache = seedFullItem();

      writeNarrowQuantity(cache, 2);

      // The full read is incomplete until an answer reads the new figure.
      expect(readDetail(cache)).toBeNull();
    });
  });

  // The five purchase fields are ONE FACT. Preserving siblings across a write
  // that CHANGES `isPurchased` is what let a collaborator's purchase inherit
  // the previous purchaser's name and amounts — and gating the UI on
  // `isPurchased` cannot help, because `isPurchased` is exactly the field the
  // narrow write sets.
  describe('a write that changes isPurchased describes a different purchase', () => {
    const writeNarrowPurchaseState = (
      cache: ReturnType<typeof makeCache>,
      isPurchased: boolean,
    ) =>
      seedFragment(cache, {
        id: ITEM_CACHE_ID,
        fragment: UseToggleShoppingItem_ItemFragmentDoc,
        fragmentName: 'useToggleShoppingItem_item',
        data: {
          ...narrowItem,
          purchaseInfo: {
            __typename: 'ShoppingListItemPurchaseInfo',
            isPurchased,
            movedToPantryAt: null,
          },
        },
      });

    it('clears the previous purchase rather than attributing it to the new one', () => {
      const cache = seedFullItem();

      // A collaborator unmarks the item, then buys it themselves. Only
      // `isPurchased` travels on the subscription push.
      writeNarrowPurchaseState(cache, false);
      writeNarrowPurchaseState(cache, true);

      const purchaseInfo = readDetail(cache)?.purchaseInfo;
      expect(purchaseInfo?.isPurchased).toBe(true);
      expect(purchaseInfo?.purchasedBy).toBeNull();
      expect(purchaseInfo?.purchasedAmount).toBeNull();
      expect(purchaseInfo?.purchasedPrice).toBeNull();
      expect(purchaseInfo?.purchasedAt).toBeNull();
    });

    it('clears by writing null, so the detail screen still renders', () => {
      const cache = seedFullItem();

      writeNarrowPurchaseState(cache, false);

      // Removing the fields would read incomplete and blank the screen — the
      // exact bug the type policy exists to prevent. Every dependent field is
      // nullable, so clearing them keeps the read complete.
      expect(readDetail(cache)).not.toBeNull();
      expect(readDetail(cache)?.purchaseInfo?.purchasedBy).toBeNull();
    });

    it('still merges field-wise while isPurchased is unchanged', () => {
      const cache = seedFullItem();

      // A list refetch of an item nobody has touched: same purchase, partial
      // selection. The amounts must survive.
      writeNarrowPurchaseState(cache, true);

      expect(readDetail(cache)?.purchaseInfo).toMatchObject({
        isPurchased: true,
        purchasedAmount: TWO_PIECES,
        purchasedPrice: perPiece(3.5),
      });
    });
  });
});

/**
 * `EntryImage` has no id and no policy, so a write replaces it whole. That is
 * right — its fields describe one photo — only while every writer carries all
 * of them (`.claude/rules/data-layer.md`). A row writer short of
 * `catalogImageId` would strip it and blank the detail.
 */
describe('the entry photo on ShoppingListItem', () => {
  type EntryImage = Unmasked<AddedShoppingListItemFieldsFragment>['image'];

  const householdPhoto = (catalogImageId: string, url: string): EntryImage => ({
    __typename: 'EntryImage',
    url,
    source: EntryImageSource.Household,
    catalogImageId,
  });

  const seedWithPhoto = (image: EntryImage) => {
    const cache = makeCache();
    seedFragment(cache, {
      id: ITEM_CACHE_ID,
      fragment: ShoppingListItemReadersFragmentDoc,
      fragmentName: 'ShoppingListItemReaders',
      data: { ...fullItem, image },
    });
    return cache;
  };

  const writeRow = (cache: ReturnType<typeof makeCache>, image: EntryImage) =>
    seedFragment(cache, {
      id: ITEM_CACHE_ID,
      fragment: AddedShoppingListItemFieldsFragmentDoc,
      fragmentName: 'AddedShoppingListItemFields',
      data: {
        __typename: 'ShoppingListItem',
        id: 'si1',
        itemName: 'Lemon juice',
        quantity: LEMON,
        categoryName: 'Produce',
        unitLabel: 'lemon',
        version: 3,
        image,
        item: null,
      },
    });

  it('keeps the detail complete through a row write', () => {
    const photo = householdPhoto('photo-1', 'https://cdn.test/1.jpg');
    const cache = seedWithPhoto(photo);

    writeRow(cache, photo);

    expect(readDetail(cache)?.image).toEqual(photo);
  });

  it('takes a different photo whole, its catalog reference included', () => {
    const cache = seedWithPhoto(
      householdPhoto('photo-1', 'https://cdn.test/1.jpg'),
    );

    writeRow(cache, householdPhoto('photo-2', 'https://cdn.test/2.jpg'));

    expect(readDetail(cache)?.image).toEqual(
      householdPhoto('photo-2', 'https://cdn.test/2.jpg'),
    );
  });
});
