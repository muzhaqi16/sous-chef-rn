import type { TypePolicies } from '@apollo/client';
import {
  mergeConnectionByNodeId,
  readByIdFromCache,
} from '#apollo/cacheFieldPolicies';

/**
 * The cache shape of the pantry's online reads: its suggestions, its stock
 * check, and a stack's batches and uses. Its stacks are the replica's rows.
 */
export const pantryTypePolicies: TypePolicies = {
  Pantry: {
    fields: {
      // `today` only moves the expiring window; keying on it would empty a warm
      // cache at midnight.
      suggestions: {
        keyArgs: ['limit', 'expirationDays'],
        merge(existing: unknown, incoming: unknown) {
          if (incoming == null) return existing;
          return incoming;
        },
      },
      // Judged on the viewer's day, cached without it: a new day keeps the last
      // check offline until the read confirms the day (`useStockCheck`).
      stockToConfirm: {
        keyArgs: ['limit'],
      },
    },
  },
  PantryItem: {
    merge: true, // Enable automatic field-level merging for partial data
    fields: {
      unit: {
        merge: false, // Always replace unit with incoming data, never merge
      },
      // The amount as shown is one value: a new one replaces the old whole.
      displayAmount: {
        merge: false,
      },
      // Without a policy, keyArgs is every argument and a `fetchMore` page
      // lands under its own cursor — the list never grows.
      usageRecordsConnection: mergeConnectionByNodeId(['orderBy']),
      // Each status filter keeps its own edge list; edges merge by node id.
      batchesConnection: mergeConnectionByNodeId(['status']),
      // Today's answer replaces the last; the day is not part of its key.
      stockConfidence: {
        keyArgs: false,
        merge: false,
      },
    },
  },
  // Only the detail reads `perUnit` and `total`: merged, a list's narrower
  // write keeps them. A reading left stale shows nothing (`currentReading`).
  PackageBreakdown: {
    merge: true,
  },
  Query: {
    fields: {
      pantry: readByIdFromCache('Pantry'),
      // By ids, so a reminder's check never answers with another's stacks. An
      // event read-back (`PantryItemsForEvents`) evicts its own list after.
      pantryItemsByIds: { keyArgs: ['ids'] },
      // `canRead` checks only that the entity exists: a `PantryItem` short one
      // `PantryItemDetail_pantryItem` field still goes to the network, so this
      // needs a detail-complete optimistic write.
      pantryItem: readByIdFromCache('PantryItem'),
    },
  },
};
