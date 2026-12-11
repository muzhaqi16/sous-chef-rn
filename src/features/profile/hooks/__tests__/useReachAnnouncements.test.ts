import { anAccount } from '#/test-utils/builders/account';
import {
  answerReach,
  answerScope,
  reachChangedElsewhere,
  reachRead,
  type ReachedScopeSeed,
} from '#/test-utils/builders/feed';
import { aHome } from '#/test-utils/builders/home';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { useReachAnnouncements } from '../useReachAnnouncements';

const ME = 'user-1';
const ACCOUNT = { kind: SyncScopeKind.User, id: ME };

interface Shared {
  scope: ReachedScopeSeed;
  seed: Seed;
}
const A_LIST: Shared = {
  scope: { kind: SyncScopeKind.ShoppingList, id: 'list-1' },
  seed: aShoppingList({ id: 'list-1' }),
};
const A_PANTRY: Shared = {
  scope: { kind: SyncScopeKind.Pantry, id: 'pantry-1' },
  seed: aPantry({ id: 'pantry-1' }),
};

/** The device opens holding `held`, and reads what the account reaches without a word. */
async function launch(server: EdgeServer, held: readonly Seed[] = []) {
  renderHookOnDevice(() => useReachAnnouncements(), {
    seed: [anAccount({ id: ME }), ...held],
    link: server.link,
    feed: true,
  });
  await reachRead(server);
}

/** Someone else changes what the account reaches to its own scope and `reached`. */
async function reachBecomes(
  server: EdgeServer,
  reached: readonly ReachedScopeSeed[],
) {
  answerReach(server, [ACCOUNT, ...reached]);
  await reachChangedElsewhere(server);
  await reachRead(server, 2);
}

/** Someone else shares `shared` with the person, whose device held none of it. */
async function sharedWith(...shared: readonly Shared[]) {
  const server = new EdgeServer();
  for (const { seed } of shared) answerScope(server, seed);
  answerReach(server, [ACCOUNT]);
  await launch(server);
  await reachBecomes(
    server,
    shared.map(({ scope }) => scope),
  );
}

/** Someone else stops sharing all the device held beside the account. */
async function unsharedFrom(...held: readonly Seed[]) {
  const server = new EdgeServer();
  await launch(server, held);
  await reachBecomes(server, []);
}

const toasted = () => jest.mocked(toastService.info).mock.calls.map(([m]) => m);

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useReachAnnouncements', () => {
  it('says the person was added to a shopping list', async () => {
    await sharedWith(A_LIST);

    expect(toasted()).toEqual(['You were added to a shopping list']);
  });

  it('says a home is no longer shared, naming no one who acted', async () => {
    await unsharedFrom(aHome({ id: 'home-1' }));

    expect(toasted()).toEqual(['A home is no longer shared with you']);
  });

  it('says it once for several lists', async () => {
    await unsharedFrom(
      aShoppingList({ id: 'list-1' }),
      aShoppingList({ id: 'list-2' }),
    );

    expect(toasted()).toEqual(['A shopping list is no longer shared with you']);
  });

  // A home's pantries come and go with it.
  it('says nothing of a pantry', async () => {
    await sharedWith(A_PANTRY, A_LIST);

    expect(toasted()).toEqual(['You were added to a shopping list']);
  });
});
