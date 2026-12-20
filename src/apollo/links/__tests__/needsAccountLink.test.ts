import {
  ApolloClient,
  ApolloLink,
  gql,
  type DocumentNode,
  Observable,
} from '@apollo/client';
import { LoginDocument } from '#operations/auth/auth.generated';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { isNeedsAccountError } from '#utils/errors/needsAccountError';
import { useStore } from '#store';
import { forgetDeviceProfile } from '#store/deviceProfile';
import { createNeedsAccountLink } from '../needsAccountLink';

const READ = gql`
  query Suggestions {
    suggestions {
      id
    }
  }
`;
const WRITE = gql`
  mutation ShareList {
    shareList {
      id
    }
  }
`;
const LIVE = gql`
  subscription Changed {
    changed {
      id
    }
  }
`;

/** What the link let through, and what the caller got for the rest. */
function sendThrough(
  query: DocumentNode,
  context: Record<string, unknown> = {},
): Promise<{ sent: string[]; error: unknown }> {
  const sent: string[] = [];
  const server = new ApolloLink(operation => {
    sent.push(operation.operationName ?? '');
    return new Observable(observer => {
      observer.next({ data: {} });
      observer.complete();
    });
  });
  const client = new ApolloClient({
    cache: makeCache(),
    link: ApolloLink.empty(),
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
  });
  return new Promise(resolve => {
    ApolloLink.execute(
      ApolloLink.from([createNeedsAccountLink(), server]),
      { query, variables: {}, context },
      { client },
    ).subscribe({
      error: (error: unknown) => resolve({ sent, error }),
      complete: () => resolve({ sent, error: undefined }),
    });
  });
}

const useApp = (who: 'withoutAccount' | 'signedIn') => {
  const person = { id: 'me', email: null, isEmailVerified: null };
  if (who === 'withoutAccount') {
    useStore.getState().setDeviceProfile({ ...person, isOnboarded: true });
  } else forgetDeviceProfile();
};

afterEach(() => forgetDeviceProfile());

describe('what a person with no account asks of the server', () => {
  beforeEach(() => useApp('withoutAccount'));

  it.each([
    ['a read', READ],
    ['a write only the server can do', WRITE],
    ['a live connection', LIVE],
  ])('%s is not sent, and says it needs an account', async (_, document) => {
    const { sent, error } = await sendThrough(document);

    expect(sent).toEqual([]);
    expect(isNeedsAccountError(error)).toBe(true);
  });

  it('a sign-in is sent', async () => {
    const { sent, error } = await sendThrough(LoginDocument);

    expect(sent).toEqual([operationNameOf(LoginDocument)]);
    expect(error).toBeUndefined();
  });

  it('a change the phone keeps itself goes on to be kept', async () => {
    const { error } = await sendThrough(WRITE, { localFirst: true });

    expect(error).toBeUndefined();
  });
});

it('sends everything for a person with an account', async () => {
  useApp('signedIn');

  for (const document of [READ, WRITE, LIVE]) {
    expect((await sendThrough(document)).sent).toEqual([
      operationNameOf(document),
    ]);
  }
});
