import type { TypePolicies } from '@apollo/client';
import { mergeConnectionByNodeId } from '#apollo/cacheFieldPolicies';

/** The user's connections still read through Apollo. */
export const profileTypePolicies: TypePolicies = {
  User: {
    fields: {
      savedRecipesConnection: mergeConnectionByNodeId(),
      reviewSubmissionsConnection: mergeConnectionByNodeId([]),
    },
  },
};
