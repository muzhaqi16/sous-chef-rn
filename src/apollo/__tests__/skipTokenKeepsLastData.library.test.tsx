import React, { type ReactNode } from 'react';
import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  Observable,
  gql,
  type TypedDocumentNode,
} from '@apollo/client';
import { ApolloProvider, skipToken, useQuery } from '@apollo/client/react';
import { act, renderHook } from '@testing-library/react-native';
import { APOLLO_DEFAULT_OPTIONS } from '../defaultOptions';

const Lookup: TypedDocumentNode<{ lookup: string }, { code: string }> = gql`
  query SkipLookup($code: String!) {
    lookup(code: $code)
  }
`;

function setup() {
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new ApolloLink(
      operation =>
        new Observable(observer => {
          observer.next({
            data: { lookup: `value-${String(operation.variables.code)}` },
          });
          observer.complete();
        }),
    ),
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApolloProvider client={client}>{children}</ApolloProvider>
  );
  return { client, wrapper };
}

// A hook whose subject can change while skipped compares `result.variables`
// with its subject before it serves `data`.
describe('a query switched to skipToken after a run', () => {
  it("keeps the last run's data and variables", async () => {
    const { client, wrapper } = setup();
    const subject: { code: string | null } = { code: 'A' };
    const { result, rerender } = renderHook(
      () =>
        useQuery(
          Lookup,
          subject.code === null
            ? skipToken
            : { variables: { code: subject.code } },
        ),
      { wrapper },
    );
    await act(() => client.query({ query: Lookup, variables: { code: 'A' } }));
    expect(result.current.data?.lookup).toBe('value-A');

    subject.code = null;
    rerender({});

    expect(result.current.data?.lookup).toBe('value-A');
    expect(result.current.variables).toEqual({ code: 'A' });
  });
});
