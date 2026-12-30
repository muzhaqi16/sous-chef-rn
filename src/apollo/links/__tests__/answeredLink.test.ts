import { ApolloClient, ApolloLink, InMemoryCache, gql } from '@apollo/client';
import type { DocumentNode, FormattedExecutionResult } from 'graphql';
import { Observable } from 'rxjs';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import {
  startAnswersSinceResync,
  wasAnsweredSinceResync,
} from '#apollo/answeredSinceResync';
import { answeredLink } from '../answeredLink';

const query = gql`
  query TestOp {
    me {
      id
    }
  }
`;

// ApolloLink.execute needs a client on its context; the downstream link below
// terminates the chain, so this one never reaches the network.
const client = new ApolloClient({
  cache: new InMemoryCache(),
  link: ApolloLink.empty(),
  defaultOptions: APOLLO_DEFAULT_OPTIONS,
});

/** Runs one operation through the link, answered with `result`. */
const answer = (document: DocumentNode, result: FormattedExecutionResult) =>
  new Promise<void>((resolve, reject) => {
    const downstream = new ApolloLink(
      () =>
        new Observable(observer => {
          observer.next(result);
          observer.complete();
        }),
    );
    ApolloLink.execute(
      ApolloLink.from([answeredLink, downstream]),
      { query: document, variables: {} },
      { client },
    ).subscribe({ error: reject, complete: resolve });
  });

describe('answeredLink', () => {
  beforeEach(() => {
    startAnswersSinceResync();
  });

  it('records a query answered without errors', async () => {
    await answer(query, { data: { me: { id: '1' } } });

    expect(wasAnsweredSinceResync('TestOp', {})).toBe(true);
  });

  it('leaves out an answer that carried errors', async () => {
    await answer(query, {
      data: { me: null },
      errors: [{ message: 'Internal server error' }],
    });

    expect(wasAnsweredSinceResync('TestOp', {})).toBe(false);
  });

  // Asked again by every catch-up otherwise, for as long as it errs.
  it('stops leaving out a query that errs every time', async () => {
    const erred = {
      data: null,
      errors: [{ message: 'Forbidden' }],
    };
    await answer(query, erred);
    await answer(query, erred);
    expect(wasAnsweredSinceResync('TestOp', {})).toBe(false);

    await answer(query, erred);

    expect(wasAnsweredSinceResync('TestOp', {})).toBe(true);
  });

  // A write is never re-asked, and a receipt parse's variables are large.
  it('leaves out a mutation', async () => {
    const mutation = gql`
      mutation TestWrite {
        touch
      }
    `;
    await answer(mutation, { data: { touch: true } });

    expect(wasAnsweredSinceResync('TestWrite', {})).toBe(false);
  });
});
