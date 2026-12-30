import { makeCache } from '../cache';

/**
 * The cache key format is not cosmetic: a queued change that names a row by id
 * alone is given its name from the key that ends in `:<id>` (`nameOfRows`).
 * Declaring `keyFields: ['id']`, Apollo's own default spelled out, switches the
 * key to `Type:{"id":"abc"}`, which that lookup never finds.
 */
describe('normalized cache key format', () => {
  const TYPES = [
    'ShoppingListItem',
    'PantryItem',
    'PantryItemBatch',
    'Unit',
    'StorageLocation',
    'Notification',
    'Category',
    'Brand',
    'Membership',
    'HomeInvite',
    'ShoppingListCollaborator',
    'Purchase',
    'Store',
    'SavedRecipe',
    'NotificationPreferences',
    'DietaryProfile',
    'UserProfile',
    'UserSettings',
    'RecipeIngredient',
    'Item',
    'Recipe',
    'MealPlan',
    'MealPlanItem',
    'User',
  ];

  it.each(TYPES)('%s keys as Type:id', typename => {
    const cache = makeCache();
    expect(cache.identify({ __typename: typename, id: 'abc123' })).toBe(
      `${typename}:abc123`,
    );
  });

  it('produces keys the queue can find by id alone', () => {
    const cache = makeCache();
    const entityId = 'clid_abc123';
    const key = cache.identify({ __typename: 'PantryItem', id: entityId });

    // As `nameOfRows` looks a row up.
    expect(key?.endsWith(`:${entityId}`)).toBe(true);
  });

  it('would have failed under the explicit-keyFields format', () => {
    // Guards the reasoning above rather than the code: if a future Apollo made
    // both forms identical, this test says so instead of quietly passing.
    const { InMemoryCache } = jest.requireActual('@apollo/client');
    const explicit = new InMemoryCache({
      typePolicies: { PantryItem: { keyFields: ['id'] } },
    });
    const key = explicit.identify({ __typename: 'PantryItem', id: 'abc123' });
    expect(key).toBe('PantryItem:{"id":"abc123"}');
    expect(key?.endsWith(':abc123')).toBe(false);
  });
});
