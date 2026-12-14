import type { StoreLineMatch } from '#graphql/generated/schemaTypes';
import { savingsLineKindOf } from '#features/shoppingList/graphql/storeLineMatch';

// The device's server answers from this build's schema, which cannot state a
// kind a later API adds; Apollo passes one through unchecked.
it('reads a kind this build does not know as No price', () => {
  expect(savingsLineKindOf('BY_WEIGHT' as StoreLineMatch)).toBe('none');
});
