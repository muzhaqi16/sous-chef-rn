import { act } from '@testing-library/react-native';
import type { ApolloLink } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { createQueueLink } from '#apollo/offlineQueue/queueLink';
import {
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import {
  heldList,
  holdListsInReplica,
  landLists,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { operationLog } from '#/test-utils/operationLog';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { UpdateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { updateShoppingListWrite } from '#features/shoppingList/offline/localWrites';
import { useStore } from '#store';
import type { ShoppingListFields } from '#entities/shoppingList/listRows.generated';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import { useLocalWrite } from '../useLocalWrite';

const LIST: ShoppingListNode = {
  __typename: 'ShoppingList',
  id: 'list-1',
  name: 'Weekly',
  version: 1,
};
const variables = { input: { id: 'list-1', version: 1, name: 'Party' } };
const fields: EntityFieldsInputs<ShoppingListFields> = {
  entity: { __typename: 'ShoppingList', id: 'list-1' },
  fields: { name: 'Party' },
};

let log = operationLog();

/** The hook over `answer`, behind `ahead` (the app's offline queue, say). */
const render = (
  answer: ReturnType<typeof recordMock>,
  ahead: ApolloLink[] = [],
) => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  landLists([LIST]);
  const hook = renderHookWithApollo(
    () =>
      useLocalWrite(updateShoppingListWrite, {
        fallback: 'Could not rename the list',
        present: 'none',
      }),
    { cache, links: [...ahead, log.link], operationMocks: [answer.mock] },
  );
  return { ...hook, cache };
};

const nameOf = () => heldList('list-1')?.name;

/** Sends, and hands back how the write settled once it has. */
async function settledBy<T>(send: () => Promise<T>): Promise<T | undefined> {
  let settled: T | undefined;
  await act(async () => {
    settled = await send();
  });
  return settled;
}

holdListsInReplica();

beforeEach(() => {
  log = operationLog();
});

afterEach(() => {
  useStore.setState({ user: null, isOnline: true });
});

const SIGNED_IN = {
  id: 'user-1',
  email: 'ada@example.com',
  isEmailVerified: true,
  isOnboarded: true,
};

describe('useLocalWrite', () => {
  it('settles applied with the answer, sending the variables it was given', async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: {
        updateShoppingList: {
          __typename: 'UpdateShoppingListPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'list-1',
            name: 'Party',
          },
        },
      },
    });
    const { result } = render(answer);

    const settled = await settledBy(() =>
      result.current.send(variables, fields),
    );

    expect(settled?.status).toBe('applied');
    expect(answer.fired).toEqual([variables]);
  });

  it('settles queued when the queue takes the write, never as a failure', async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: { updateShoppingList: null },
    });
    const { result } = render(answer);

    const settled = await settledBy(() =>
      result.current.send(variables, fields),
    );

    expect(settled?.status).toBe('queued');
    expect(settled?.failure).toBeUndefined();
  });

  it('settles failed on a refusal, told in the copy the hook names', async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: {
        updateShoppingList: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'unknownField' }],
        },
      },
    });
    const { result } = render(answer);

    const settled = await settledBy(() =>
      result.current.send(variables, fields),
    );

    expect(settled?.status).toBe('failed');
    expect(settled?.failure?.body).toBe('Could not rename the list');
    // A refusal drops the pending layer: the row reads as the server holds it.
    expect(nameOf()).toBe('Weekly');
  });

  it('shows the fields at once, before the server answers', async () => {
    const answer = recordMock(UpdateShoppingListDocument, { held: true });
    const { result } = render(answer);

    await act(async () => {
      void result.current.send(variables, fields);
    });

    expect(nameOf()).toBe('Party');
  });

  it("takes a send's own settle options over the hook's", async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: {
        updateShoppingList: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
          issues: [{ path: 'unknownField' }],
        },
      },
    });
    const { result } = render(answer);

    const settled = await settledBy(() =>
      result.current.send(variables, fields, {
        settle: { fallback: 'Could not save this one' },
      }),
    );

    expect(settled?.failure?.body).toBe('Could not save this one');
  });

  it('says a send is on its way until the server answers', async () => {
    const answer = recordMock(UpdateShoppingListDocument, { held: true });
    const { result } = render(answer);
    expect(result.current.sending).toBe(false);

    await act(async () => {
      void result.current.send(variables, fields);
      await log.requested(UpdateShoppingListDocument);
    });

    expect(result.current.sending).toBe(true);
  });

  it('sends what its ready step hands it, once that step is done', async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: { updateShoppingList: null },
    });
    const { result } = render(answer);
    const renamed = { input: { ...variables.input, name: 'Picnic' } };

    await settledBy(() =>
      result.current.send(variables, fields, {
        ready: async write => ({ ...write, variables: renamed }),
      }),
    );

    expect(answer.fired).toEqual([renamed]);
  });

  it('settles an online-only send failed offline, unsent and never queued', async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: { updateShoppingList: null },
    });
    const { result } = render(answer, [createQueueLink()]);
    // Signed in, so the queue would take a local-first send.
    act(() => {
      useStore.setState({ user: SIGNED_IN, isOnline: false });
    });

    const settled = await settledBy(() =>
      result.current.send(variables, fields, { online: true }),
    );

    expect(settled?.status).toBe('failed');
    expect(answer.fired).toEqual([]);
    expect(nameOf()).toBe('Weekly');
  });

  it('settles failed, unsent and untold, when its ready step leaves nothing to send', async () => {
    const answer = recordMock(UpdateShoppingListDocument, {
      data: { updateShoppingList: null },
    });
    const { result } = render(answer);

    const settled = await settledBy(() =>
      result.current.send(variables, fields, { ready: async () => null }),
    );

    expect(settled).toEqual({ status: 'failed', data: undefined });
    expect(answer.fired).toEqual([]);
    expect(nameOf()).toBe('Weekly');
  });
});
