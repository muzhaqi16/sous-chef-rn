import type { TypePolicies } from '@apollo/client';
import { mergeConnectionByNodeId } from '#apollo/cacheFieldPolicies';

/** The user's connections still read through Apollo. */
export const profileTypePolicies: TypePolicies = {
  User: {
    fields: {
      savedRecipesConnection: mergeConnectionByNodeId(),
      // Keyed on filters + orderBy so the unread-badge query and the filtered
      // history feed keep separate paginated lists; edges merge by node id
      // so fetchMore appends pages.
      notificationsConnection: mergeConnectionByNodeId(['filters', 'orderBy']),
      reviewSubmissionsConnection: mergeConnectionByNodeId([]),
    },
  },
};
