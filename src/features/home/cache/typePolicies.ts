import type { StrictTypedTypePolicies } from '#graphql/generated/typePolicies.generated';
import {
  mergeConnectionByNodeId,
  readByIdFromCache,
} from '#apollo/cacheFieldPolicies';

/**
 * A home's connections merge by node id, so `fetchMore` appends. `makeCache()`
 * throws rather than let two features overwrite each other on one field.
 */
export const homeTypePolicies: StrictTypedTypePolicies = {
  Home: {
    fields: {
      invitesConnection: mergeConnectionByNodeId(),
      purchasesConnection: mergeConnectionByNodeId(),
    },
  },
  Query: {
    fields: {
      home: readByIdFromCache('Home'),
    },
  },
};
