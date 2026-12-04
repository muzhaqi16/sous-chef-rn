import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  HealthGoal,
  Intolerance,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { GetDietaryProfileDocument } from '#operations/user/user.generated';
import type { RootState } from '#store/index';
import { useRestrictionsInPlay } from '../useRestrictionsInPlay';

jest.mock('#store/useAppStore', () => {
  const getState = () => ({ user: { id: 'user-1' } } as Partial<RootState>);
  return {
    useAppStore: jest.fn(
      <T>(selector: (state: RootState) => T): T =>
        selector(getState() as RootState),
    ),
    useUser: () => getState().user,
    useUserId: () => getState().user?.id,
  };
});

interface Restriction {
  id: string;
  diet: null;
  intolerance: Intolerance | null;
  healthGoal: HealthGoal | null;
  religiousDiet: null;
  item: null;
  severity: RestrictionSeverity;
}

const peanutAllergy: Restriction = {
  id: 'r-peanut',
  diet: null,
  intolerance: Intolerance.Peanut,
  healthGoal: null,
  religiousDiet: null,
  item: null,
  severity: RestrictionSeverity.Allergy,
};
const lowCarbGoal: Restriction = {
  id: 'r-goal',
  diet: null,
  intolerance: null,
  healthGoal: HealthGoal.LowCarb,
  religiousDiet: null,
  item: null,
  severity: RestrictionSeverity.Goal,
};

const ownProfile = (restrictions: Restriction[] | null) =>
  recordMock(GetDietaryProfileDocument, {
    data: {
      me: {
        id: 'user-1',
        dietaryProfile: restrictions
          ? { id: 'profile-1', userId: 'user-1', restrictions }
          : null,
      },
    },
  });

/** The home held, its row stating what a member shares. */
const holdNeeds = (restrictions: Restriction[]) => {
  holdHomes([{ id: 'home-1', name: 'Home' }]);
  landListSeed({
    __typename: 'Home',
    id: 'home-1',
    dietaryNeeds: restrictions.length
      ? [
          {
            __typename: 'MemberDietaryNeeds',
            membership: {
              __typename: 'Membership',
              id: 'm-2',
              userId: 'user-2',
            },
            // A home never sees a member's religious diet.
            restrictions: restrictions.map(
              ({ religiousDiet: _private, ...shared }) => shared,
            ),
          },
        ]
      : [],
  });
};

const render = (profile: ReturnType<typeof ownProfile>) =>
  renderHookWithApollo(() => useRestrictionsInPlay('home-1'), {
    operationMocks: [profile.mock],
  });

holdListsInReplica();

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useRestrictionsInPlay', () => {
  it('is in play with the user’s own restriction', async () => {
    holdNeeds([]);
    const { result } = render(ownProfile([peanutAllergy]));
    await drainTimers();
    expect(result.current).toBe(true);
  });

  it('is in play with only a member’s shared restriction', async () => {
    holdNeeds([peanutAllergy]);
    const { result } = render(ownProfile(null));
    await drainTimers();
    expect(result.current).toBe(true);
  });

  it('is not in play when the only restriction is a health goal', async () => {
    holdNeeds([]);
    const { result } = render(ownProfile([lowCarbGoal]));
    await drainTimers();
    expect(result.current).toBe(false);
  });

  it('is not in play with no restriction anywhere', async () => {
    holdNeeds([]);
    const { result } = render(ownProfile(null));
    await drainTimers();
    expect(result.current).toBe(false);
  });

  it('is unknown while the home is not held yet', async () => {
    const noProfile = ownProfile(null);
    const { result } = render(noProfile);

    await drainTimers();

    expect(noProfile.fired).toHaveLength(1);
    expect(result.current).toBeNull();
  });
});
