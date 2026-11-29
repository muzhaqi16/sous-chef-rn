import type {
  ApolloClient,
  OperationVariables,
  TypedDocumentNode,
} from '@apollo/client';
import type { DocumentNode } from 'graphql';

/**
 * The list a page belongs to: `useQuery`'s `observable` satisfies it, and a
 * typed document keeps its answer typed.
 */
export interface PagedQuery<
  TData = unknown,
  TVariables extends OperationVariables = OperationVariables,
> {
  query: DocumentNode | TypedDocumentNode<TData, TVariables>;
  variables: TVariables;
}

/**
 * The next page of a list, read beside its watcher and merged by the list's
 * field policy. A `fetchMore` runs on the watcher, and Apollo delivers it no
 * cache change until that ends, so a tick would show only once the page landed.
 * A page is never answered from the list the cache already merged.
 */
export async function fetchPage<
  TData = unknown,
  TVariables extends OperationVariables = OperationVariables,
>(
  client: ApolloClient,
  { query, variables }: PagedQuery<TData, TVariables>,
  page: Partial<TVariables>,
) {
  const result = await client.query({
    query,
    variables: { ...variables, ...page },
    fetchPolicy: 'network-only',
    errorPolicy: 'none',
    context: { page: true, oneShot: true },
  });
  // A watcher hears of a write on a zero timer, queued by now, so the list shows
  // the page before its caller asks for the next from the new cursor.
  await new Promise(resolve => setTimeout(resolve, 0));
  return result;
}
