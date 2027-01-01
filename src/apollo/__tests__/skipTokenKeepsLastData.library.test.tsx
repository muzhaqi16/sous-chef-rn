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

function setup(valueOf = (code: unknown) => `value-${String(code)}`) {
  const client = new ApolloClient({
    cache: new InMemoryCache(),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new ApolloLink(
      operation =>
        new Observable(observer => {
          observer.next({
            data: { lookup: valueOf(operation.variables.code) },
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

// A hook whose subject can change serves `data` only while it asks for one.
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

describe('a query given other variables', () => {
  it("holds their answer, `variables` still the last ones' where both answers are equal and held", async () => {
    const { client, wrapper } = setup(() => 'none');
    for (const code of ['A', 'B']) {
      await client.query({ query: Lookup, variables: { code } });
    }
    const subject = { code: 'A' };
    const { result, rerender } = renderHook(
      () =>
        useQuery(Lookup, {
          variables: { code: subject.code },
          fetchPolicy: 'cache-first',
        }),
      { wrapper },
    );

    subject.code = 'B';
    rerender({});

    expect(result.current.observable.variables).toEqual({ code: 'B' });
    expect(result.current).toMatchObject({
      data: { lookup: 'none' },
      loading: false,
      variables: { code: 'A' },
    });
  });
});
