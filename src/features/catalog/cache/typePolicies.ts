import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import type { KeyArgsFunction } from '@apollo/client/cache';
import type { StoreValue } from '@apollo/client/utilities';
import { readByIdFromCache } from '#apollo/cacheFieldPolicies';

/**
 * A lookup answers with the scanned barcode's own pack, on the item every pack
 * of it shares, so those facts are kept by lookup: a 28 oz can read after a
 * 14 oz one leaves the first one's size. Read without a lookup, they are the
 * item's own.
 */
const packFact = {
  keyArgs: ((_args, { variables }) =>
    variables?.lookup ? ['$lookup'] : false) satisfies KeyArgsFunction,
};

/**
 * A catalog item's media and nutrition survive a response that OMITS them, while an explicit null still clears — that is how an image is removed.
 *
 * Merged into the cache by `makeCache()`, which throws rather than let two
 * features silently overwrite each other on the same field.
 */
export const catalogTypePolicies: StrictTypedTypePolicies = {
  Item: {
    merge: true, // Enable automatic field-level merging for partial data
    fields: {
      imageUrl: {
        // Preserve existing imageUrl only if the field was not included in the response
        // (incoming === undefined). Allow explicit null through so users can remove images.
        merge(existing: StoreValue, incoming: StoreValue) {
          if (incoming === undefined) {
            return existing;
          }
          return incoming;
        },
      },
      images: {
        merge(existing: StoreValue, incoming: StoreValue) {
          if (incoming === undefined) {
            return existing;
          }
          return incoming;
        },
      },
      // A ranked list with no row ids: each answer replaces the last, since
      // merging two would mix two rankings.
      storePrices: { merge: false },
      similarStorePrices: { merge: false },
      priceComparison: { merge: false },
      netWeight: packFact,
      netWeightKind: packFact,
      packageSize: packFact,
      packs: packFact,
      matchedVariation: packFact,
      variationBrand: packFact,
      // Counted in packages only where the pack's size is known.
      trackingUnit: {
        keyArgs: (args, { variables }) => {
          if (!args?.pantryId) return false;
          return variables?.lookup ? ['pantryId', '$lookup'] : ['pantryId'];
        },
      },
    },
  },
  // No id: a query asking for the usual in a second unit joins the summary
  // the scan's lookup stored instead of replacing it.
  HouseholdPriceSummary: { merge: true },
  HouseholdUsualPrice: { merge: true },
  Query: {
    fields: {
      // A scan's lookup stores the item whole, so a by-id read off it asks nothing.
      item: readByIdFromCache('Item'),
    },
  },
};
