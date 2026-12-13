/**
 * The shared `purchaseInfo` fragment selects the whole record the
 * `partialPurchaseInfo` lint entry counts as complete.
 *
 * `apollo/cache.ts` gives `ShoppingListItemPurchaseInfo` a merge that CLEARS
 * every field a write omits whenever that write changes `isPurchased`, so a
 * partial selection erases the quantity, date, price or purchaser it leaves
 * out. The lint entry refuses one; its record and the fragment are one list,
 * held equal here, so a field added to the fragment alone cannot let a short
 * inline reader through.
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parse, Kind } from 'graphql';

const { PURCHASE_INFO_RECORD } =
  require('../../eslint/restrictedSyntax.js') as {
    PURCHASE_INFO_RECORD: readonly string[];
  };

const SHARED_FRAGMENT = 'ShoppingListItemPurchaseInfoFragment';

it('the shared fragment defines the whole record', () => {
  const fragmentsFile = resolve(
    __dirname,
    '../../src/features/shoppingList/graphql/shoppingListFragments.graphql',
  );
  const fragment = parse(readFileSync(fragmentsFile, 'utf8')).definitions.find(
    d =>
      d.kind === Kind.FRAGMENT_DEFINITION && d.name.value === SHARED_FRAGMENT,
  );

  expect(fragment).toBeDefined();
  if (fragment?.kind !== Kind.FRAGMENT_DEFINITION) return;

  const fields = fragment.selectionSet.selections.flatMap(s =>
    s.kind === Kind.FIELD ? [s.name.value] : [],
  );
  expect([...fields].sort()).toEqual([...PURCHASE_INFO_RECORD].sort());
});
