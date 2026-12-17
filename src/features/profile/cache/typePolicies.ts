import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import { mergeConnectionByNodeId } from '#apollo/cacheFieldPolicies';

/** The user's connections still read through Apollo. */
export const profileTypePolicies: StrictTypedTypePolicies = {
  User: {
    fields: {
      reviewSubmissionsConnection: mergeConnectionByNodeId([]),
    },
  },
};
