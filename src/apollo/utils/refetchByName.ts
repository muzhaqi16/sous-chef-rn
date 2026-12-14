import type { ApolloClient } from '@apollo/client';
import type { QueryName } from '#graphql/generated/mutationDocuments.generated';

/**
 * Refetches the watched queries a name declares, for a query another feature
 * owns and so cannot import: Apollo matches nothing for an unknown name, so
 * the names are the generated `QueryName`.
 */
export const refetchByName = (
  client: ApolloClient,
  names: readonly QueryName[],
) => client.refetchQueries({ include: [...names] });
