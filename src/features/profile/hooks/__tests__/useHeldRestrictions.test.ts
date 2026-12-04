import { act } from '@testing-library/react-native';
import {
  landListSeed,
  recordMock,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import {
  Diet,
  HealthGoal,
  Intolerance,
  ReligiousDiet,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { GetDietaryProfileDocument } from '#operations/user/user.generated';
import type { RootState } from '#store/index';
import { operationLog } from '#/test-utils/operationLog';
import { useHeldRestrictions } from '../useHeldRestrictions';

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

const restriction = (
  id: string,
  fields: {
    diet?: Diet;
    intolerance?: Intolerance;
    healthGoal?: HealthGoal;
  },
) => ({
  id,
  diet: fields.diet ?? null,
  intolerance: fields.intolerance ?? null,
  healthGoal: fields.healthGoal ?? null,
  item: null,
  severity: RestrictionSeverity.Preference,
});
/** The user's own row, which alone can carry a religious diet. */
const ownRestriction = (
  id: string,
  fields: Parameters<typeof restriction>[1] & { religiousDiet?: ReligiousDiet },
) => ({
  ...restriction(id, fields),
  religiousDiet: fields.religiousDiet ?? null,
});

holdListsInReplica();

describe('useHeldRestrictions', () => {
  it('names each restriction once, own and shared, and no health goal', async () => {
    const own = recordMock(GetDietaryProfileDocument, {
      data: {
        me: {
          id: 'user-1',
          dietaryProfile: {
            id: 'profile-1',
            userId: 'user-1',
            restrictions: [
              ownRestriction('r-veg', { diet: Diet.Vegetarian }),
              ownRestriction('r-goal', { healthGoal: HealthGoal.LowCarb }),
              ownRestriction('r-halal', { religiousDiet: ReligiousDiet.Halal }),
            ],
          },
        },
      },
    });
    holdHomes([{ id: 'home-1', name: 'Home' }]);
    landListSeed({
      __typename: 'Home',
      id: 'home-1',
      dietaryNeeds: [
        {
          __typename: 'MemberDietaryNeeds',
          membership: { __typename: 'Membership', id: 'm-2', userId: 'user-2' },
          restrictions: [
            restriction('r-veg-2', { diet: Diet.Vegetarian }),
            restriction('r-peanut', { intolerance: Intolerance.Peanut }),
          ],
        },
      ],
    });
    const log = operationLog();
    const { result } = renderHookWithApollo(
      () => useHeldRestrictions('home-1'),
      { operationMocks: [own.mock], links: [log.link] },
    );

    // The read is awaited by its own answer, never a clock.
    await act(async () => {
      await log.answered(GetDietaryProfileDocument);
    });

    expect(result.current).toEqual({
      restrictions: [
        {
          diet: Diet.Vegetarian,
          religiousDiet: null,
          intolerance: null,
          item: null,
        },
        {
          diet: null,
          religiousDiet: ReligiousDiet.Halal,
          intolerance: null,
          item: null,
        },
        {
          diet: null,
          religiousDiet: null,
          intolerance: Intolerance.Peanut,
          item: null,
        },
      ],
      complete: true,
    });
  });
});
