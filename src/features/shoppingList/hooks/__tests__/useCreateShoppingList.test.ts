import { act } from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import type { MockFor } from '#/test-utils/apolloMockProvider';
import {
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { createLocalShoppingListItem } from '#entities/shoppingList/items';
import { CreateShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useUser } from '#store/useAppStore';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { useCreateShoppingList } from '../useCreateShoppingList';
import type { CreateShoppingListOutcome } from '../useCreateShoppingList';

// The hook only reads the auth identity through this selector.
jest.mock('#store/useAppStore', () => ({
  useUser: jest.fn(),
}));

const mockUser = {
  id: 'user-1',
  email: 'tani@example.com',
  emailVerified: true,
  onBoarded: true,
};

/**
 * Drives the real `CreateShoppingList` operation. `variables` always matches,
 * as the hook mints the row's cuid id itself, and records what was sent.
 */
const createMock = (
  outcome: { result?: MockedResponse['result']; error?: Error },
  sent: unknown[] = [],
): MockFor<typeof CreateShoppingListDocument> => ({
  request: {
    query: CreateShoppingListDocument,
    variables: vars => {
      sent.push(vars);
      return true;
    },
  },
  ...outcome,
});

const answered = (id: string, name: string) => ({
  data: {
    createShoppingList: {
      __typename: 'CreateShoppingListPayload',
      shoppingList: { __typename: 'ShoppingList', id, name },
    },
  },
});

/** What `queueLink` emits for a queued mutation: the field present but null. */
const queued = { data: { createShoppingList: null } };

const refused = {
  data: {
    createShoppingList: {
      __typename: 'ValidationError',
      code: 'VALIDATION_FAILED',
      message: 'Name is required',
      issues: [{ path: 'name' }],
    },
  },
};

const FALLBACK = 'Failed to create list';
const CUID = /^(?:[a-z][0-9a-z]{23,31}|[0-9a-fA-F]{24})$/;

const lines = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    id: `line-${index}`,
    item: { inline: { name: `Item ${index}` } },
  }));

const create = async (
  operationMocks: MockedResponse[],
  { name = 'Weekly', lineCount = 0 } = {},
) => {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  const { result } = renderHookWithApollo(
    () => useCreateShoppingList(FALLBACK),
    { cache, operationMocks },
  );
  const items = lines(lineCount);
  let outcome: CreateShoppingListOutcome<(typeof items)[number]> | undefined;
  await act(async () => {
    outcome = await result.current.createShoppingList(
      { name },
      {
        items,
        rowOf: (line, listId) =>
          createLocalShoppingListItem(line.id, {
            shoppingListId: listId,
            itemName: line.item.inline.name,
          }),
      },
    );
  });
  return { outcome };
};

/** The ids the device shows in `table`. */
const shownIds = (table: string) =>
  (heldReplica()?.read(`SELECT id FROM ${table}`, []) ?? []).map(row =>
    String(row.id),
  );

/** Whether the server's copy under the device's rows holds `id`. */
const serverHolds = (table: string, id: string) =>
  (
    heldReplica()?.read(
      'SELECT row FROM row_shadow WHERE table_name = ? AND id = ?',
      [table, id],
    ) ?? []
  ).every(row => row.row !== null);

holdListsInReplica();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useUser).mockReturnValue(mockUser);
});

describe('useCreateShoppingList', () => {
  it('sends a minted id and returns the server’s list', async () => {
    const sent: { input?: { id?: string; name?: string } }[] = [];

    const { outcome } = await create([
      createMock({ result: answered('srv-echo', 'Weekly') }, sent),
    ]);

    // Matches the server id validator (cuid2 or legacy cuid v1 / 24-char hex).
    expect(sent[0]?.input?.id).toMatch(CUID);
    expect(sent[0]?.input?.name).toBe('Weekly');
    expect(outcome).toMatchObject({
      status: 'created',
      shoppingList: { id: 'srv-echo', name: 'Weekly' },
    });
  });

  it('holds a queued list under its minted id, outside the server’s data', async () => {
    const { outcome } = await create([createMock({ result: queued })]);

    expect(outcome?.status).toBe('created');
    expect(outcome?.status === 'created' && outcome.shoppingList.id).toMatch(
      CUID,
    );
    expect(outcome).toMatchObject({ shoppingList: { name: 'Weekly' } });
    const [shown] = shownIds(SHOPPING_LIST_TABLE.name);
    expect(shownIds(SHOPPING_LIST_TABLE.name)).toHaveLength(1);
    expect(serverHolds(SHOPPING_LIST_TABLE.name, shown ?? '')).toBe(false);
  });

  it('leaves nothing of a refused list, and reports it in the caller’s copy', async () => {
    const { outcome } = await create([createMock({ result: refused })]);

    expect(outcome).toEqual({ status: 'failed', body: FALLBACK });
    expect(shownIds(SHOPPING_LIST_TABLE.name)).toEqual([]);
  });

  it('leaves nothing when the request never reaches the server', async () => {
    // Under `errorPolicy: 'all'` a transport failure RESOLVES with `error` set
    // and no payload — that is what the app actually sees.
    const { outcome } = await create([
      createMock({ error: new Error('network down') }),
    ]);

    expect(outcome).toEqual({ status: 'failed', body: FALLBACK });
    expect(shownIds(SHOPPING_LIST_TABLE.name)).toEqual([]);
  });

  it('reports a coded resolved error in its code’s copy, not the generic failure', async () => {
    const rateLimited = Object.assign(new Error('rate limited'), {
      errors: [
        {
          message: 'Too many requests',
          extensions: { code: 'OPERATION_RATE_LIMITED', retryAfter: 600 },
        },
      ],
    });

    const { outcome } = await create([createMock({ error: rateLimited })]);

    expect(outcome).toEqual({
      status: 'failed',
      body: 'Too many requests. Please try again in 10 minutes.',
    });
  });

  it('shows nothing ahead of the answer with no auth identity', async () => {
    jest.mocked(useUser).mockReturnValue(null);

    const { outcome } = await create([createMock({ result: queued })]);

    expect(shownIds(SHOPPING_LIST_TABLE.name)).toEqual([]);
    expect(outcome).toEqual({ status: 'failed', body: FALLBACK });
  });

  describe('made with starting lines', () => {
    it('holds the lines one create carries, and leaves the rest to send', async () => {
      const sent: { input?: { items?: unknown[] } }[] = [];

      const { outcome } = await create([createMock({ result: queued }, sent)], {
        lineCount: 60,
      });

      expect(shownIds(SHOPPING_LIST_ITEM_TABLE.name)).toHaveLength(50);
      expect(sent[0]?.input?.items).toHaveLength(50);
      expect(outcome?.status === 'created' && outcome.unsent).toHaveLength(10);
    });

    it('takes its lines back with a refused create', async () => {
      const { outcome } = await create([createMock({ result: refused })], {
        lineCount: 60,
      });

      expect(outcome?.status).toBe('failed');
      expect(shownIds(SHOPPING_LIST_ITEM_TABLE.name)).toEqual([]);
    });
  });
});
