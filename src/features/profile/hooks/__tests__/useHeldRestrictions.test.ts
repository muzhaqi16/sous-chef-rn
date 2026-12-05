import {
  landListSeed,
  renderHookWithApollo,
  seedAccount,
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
import type { RootState } from '#store/index';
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
  it('names each restriction once, own and shared, and no health goal', () => {
    // The account's feed lands them in the order they were added.
    landListSeed(
      [
        ownRestriction('r-veg', { diet: Diet.Vegetarian }),
        ownRestriction('r-goal', { healthGoal: HealthGoal.LowCarb }),
        ownRestriction('r-halal', { religiousDiet: ReligiousDiet.Halal }),
      ].map((own, index) => ({
        __typename: 'DietaryRestriction',
        ...own,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString(),
      })),
    );
    seedAccount({
      id: 'user-1',
      dietaryProfile: { __typename: 'DietaryProfile', id: 'profile-1' },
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
    const { result } = renderHookWithApollo(
      () => useHeldRestrictions('home-1'),
      { operationMocks: [] },
    );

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
