import {
  recordMock,
  renderHookWithApollo,
  seedCache,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { JoinHomeByCodeDocument } from '#operations/home/home.generated';
import { useJoinHomeByCode } from '../useJoinHomeByCode';
import { feedEngine } from '#apollo/feed/feedEngine';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';

/** The rest of the node is completed from the SDL. */
type JoinedHome = { __typename: 'Home'; id: string; name: string } | null;

const joinMock = (
  home: JoinedHome = null,
  landingListId: string | null = null,
) =>
  recordMock(JoinHomeByCodeDocument, {
    data: {
      joinHomeByCode: {
        __typename: 'JoinHomeByCodePayload',
        membership: {
          __typename: 'Membership',
          id: 'member-2',
          homeId: 'home-2',
        },
        home,
        landingShoppingList: landingListId
          ? { __typename: 'ShoppingList', id: landingListId }
          : null,
      },
    },
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

// A code never undoes a removal: the person is told why, in the app's words,
// and where to turn.
it('sends the list a join link names, and answers the one the server opens', async () => {
  const join = joinMock(
    { __typename: 'Home', id: 'home-2', name: 'Home 2' },
    'list-7',
  );
  const { result } = renderHookWithApollo(
    () => useJoinHomeByCode({ code: '', skip: true }),
    { cache: seedCache([]), operationMocks: [join.mock] },
  );

  const outcome = await drained(() =>
    result.current.joinHome('ABCD', 'list-7'),
  );

  expect(join.fired).toEqual([
    { input: { joinCode: 'ABCD', landingShoppingListId: 'list-7' } },
  ]);
  expect(outcome).toMatchObject({ joined: true, landingListId: 'list-7' });
});

it('tells a removed member to ask for an invite back', async () => {
  const refused = recordMock(JoinHomeByCodeDocument, {
    data: {
      joinHomeByCode: {
        __typename: 'ForbiddenError',
        code: ErrorCode.HomeMembershipRemoved,
        message: 'You cannot rejoin this home',
      },
    },
  });
  const { result } = renderHookWithApollo(
    () => useJoinHomeByCode({ code: '', skip: true }),
    { operationMocks: [refused.mock] },
  );

  let outcome: Awaited<ReturnType<typeof result.current.joinHome>> | undefined;
  outcome = await drained(() => result.current.joinHome('ABC123'));

  expect(outcome).toEqual({
    joined: false,
    body: t('errors.codes.homeMembershipRemoved'),
  });
});

describe('with the replica open', () => {
  beforeEach(() => {
    openReplicaForSeeds();
  });

  afterEach(() => {
    dropReplicaForSeeds();
    jest.restoreAllMocks();
  });

  const joining = () => {
    const join = joinMock();
    const { result } = renderHookWithApollo(
      () => useJoinHomeByCode({ code: '', skip: true }),
      { operationMocks: [join.mock] },
    );
    return () => result.current.joinHome('ABCD');
  };

  // The default-home guard swaps out a selected home the device does not hold.
  it('reports the joined home known once the feed holds its row', async () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp').mockImplementation(() => {
      holdHomes([{ id: 'home-2', name: 'Home 2' }]);
    });
    const join = joining();

    const outcome = await drained(join);

    expect(outcome).toEqual({
      joined: true,
      homeId: 'home-2',
      homeKnown: true,
      landingListId: null,
    });
    expect(catchUp).toHaveBeenCalled();
  });

  it('waits for the row of a read still running', async () => {
    jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    jest
      .spyOn(feedEngine, 'whenSettled')
      .mockReturnValue(new Promise<void>(() => {}));
    const join = joining();

    const outcome = join();
    await drainTimers();
    holdHomes([{ id: 'home-2', name: 'Home 2' }]);

    await expect(outcome).resolves.toMatchObject({ homeKnown: true });
  });

  it('reports the home unknown when the pass ends without it', async () => {
    jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    jest.spyOn(feedEngine, 'whenSettled').mockResolvedValue();
    const join = joining();

    const outcome = await drained(join);

    expect(outcome).toMatchObject({ joined: true, homeKnown: false });
  });
});
