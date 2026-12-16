import { anAccount } from '#/test-utils/builders/account';
import {
  answerReach,
  answerScope,
  reachChangedElsewhere,
  reachRead,
} from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { UserFeedSnapshotDocument } from '#features/profile/offline/userFeed.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useHoldsSaves } from '../heldRecipes';

const ME = 'user-1';

describe('useHoldsSaves', () => {
  it('holds the saves once an account with none is read in full after the reach', async () => {
    const server = new EdgeServer();
    answerScope(server, anAccount({ id: ME }));
    answerReach(server, [{ kind: SyncScopeKind.User, id: ME }]);
    // Refused once, the account is read in full on the next pass, which reads
    // the whole reach first: that full read, with no save, is its last write.
    server.fails(
      UserFeedSnapshotDocument,
      {
        message: 'Query cost exceeds the maximum',
        extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
      },
      { times: 1 },
    );
    const { result } = renderHookOnDevice(() => useHoldsSaves(), {
      seed: [anAccount({ id: ME, held: false })],
      link: server.link,
      feed: true,
    });
    await reachRead(server);
    expect(result.current).toBe(false);

    await reachChangedElsewhere(server);
    await reachRead(server, 2);

    expect(result.current).toBe(true);
  });
});
