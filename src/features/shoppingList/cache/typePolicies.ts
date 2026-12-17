import type { Reference, StoreObject } from '@apollo/client';
import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import { isReference } from '@apollo/client';
import type { FieldMergeFunctionOptions } from '@apollo/client/cache';
import type { StoreValue } from '@apollo/client/utilities';
import { mergeConnectionByNodeId } from '#apollo/cacheFieldPolicies';

/**
 * What Apollo's cache still holds of a list: the server's reads beside the
 * rows the device holds (a line's purchases, a list's suggestions).
 */
export const shoppingListTypePolicies: StrictTypedTypePolicies = {
  ShoppingListItem: {
    fields: {
      // Purchase history is a cursor-paginated connection; merge pages by
      // node id (keyed on orderBy only, so first/after don't fragment the
      // cache entry) so `fetchMore` appends instead of replacing.
      purchasesConnection: mergeConnectionByNodeId(['orderBy']),
    },
  },
  // ONE FACT: an unchanged `isPurchased` merges field-wise (an answer states
  // the purchase in several shapes); a changed one sets what it omits to
  // `null`, so the last purchase is never read as the new one's.
  ShoppingListItemPurchaseInfo: {
    merge(
      existing: StoreObject | Reference | undefined,
      incoming: StoreObject,
      options: FieldMergeFunctionOptions,
    ) {
      // Never a reference in practice, but the type admits one, and
      // `Object.keys` on it would write `{ __ref: null }` over the object.
      if (!existing || isReference(existing)) return incoming;
      const wasPurchased = options.readField('isPurchased', existing);
      const isPurchased = options.readField('isPurchased', incoming);
      if (isPurchased === undefined || isPurchased === wasPurchased) {
        return options.mergeObjects(existing, incoming);
      }
      const cleared: Record<string, null> = {};
      for (const field of Object.keys(existing)) {
        if (field !== '__typename' && !(field in incoming)) {
          cleared[field] = null;
        }
      }
      return options.mergeObjects({ ...existing, ...cleared }, incoming);
    },
  },
  ShoppingList: {
    fields: {
      suggestions: {
        merge(existing: StoreValue | undefined, incoming: StoreValue) {
          if (incoming == null) return existing;
          return incoming;
        },
      },
    },
  },
};
