import type { Unmasked } from '@apollo/client/masking';
import {
  completeMockedResponse,
  recordMock,
  renderHookWithApollo,
  seedCache,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import {
  GetRecipeDocument,
  type GetRecipeQuery,
} from '#features/recipes/graphql/recipe.generated';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import {
  DietaryAlertState,
  Intolerance,
  MembershipRole,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { RecipeDietaryAlertsDocument } from '../useRecipeDietaryAlerts.generated';
import { useRecipeDietaryAlerts } from '../useRecipeDietaryAlerts';

let mockHomeId: string | null = 'home-1';
jest.mock('#store/useAppStore', () => ({
  useSelectedHomeId: () => mockHomeId,
  useUser: () => ({ id: 'u-me' }),
}));
jest.mock('#hooks/app/useIsApiUnavailable', () => ({
  useIsApiUnavailable: () => false,
}));
let mockRestrictionsInPlay: boolean | null = true;
jest.mock('#features/profile/hooks/useRestrictionsInPlay', () => ({
  useRestrictionsInPlay: () => mockRestrictionsInPlay,
}));

const TANI = { id: 'm-tani' };
const ME = { id: 'm-me' };
const PEANUT = {
  id: 'r-peanut',
  diet: null,
  intolerance: Intolerance.Peanut,
  healthGoal: null,
  religiousDiet: null,
  item: null,
  severity: RestrictionSeverity.Allergy,
};
const BACON = {
  id: 'r-bacon',
  diet: null,
  intolerance: null,
  healthGoal: null,
  religiousDiet: null,
  item: { id: 'bacon', name: 'bacon' },
  severity: RestrictionSeverity.Preference,
};

const row = (
  id: string,
  alerts: {
    state: DietaryAlertState;
    membership: typeof TANI;
    restriction: typeof PEANUT | typeof BACON;
  }[],
) => ({ node: { id, dietaryAlerts: alerts } });

const alertsMock = () =>
  recordMock(RecipeDietaryAlertsDocument, {
    data: {
      recipe: {
        id: 'recipe-1',
        ingredientsConnection: {
          edges: [
            row('bacon-row', [
              {
                state: DietaryAlertState.Contains,
                membership: ME,
                restriction: BACON,
              },
            ]),
            row('sauce-row', [
              {
                state: DietaryAlertState.MayContain,
                membership: TANI,
                restriction: PEANUT,
              },
            ]),
            row('satay-row', [
              {
                state: DietaryAlertState.Contains,
                membership: TANI,
                restriction: PEANUT,
              },
            ]),
            row('rice-row', []),
          ],
          pageInfo: {},
          totalCount: 4,
        },
      },
    },
  });

const cleanRecipeMock = () =>
  recordMock(RecipeDietaryAlertsDocument, {
    data: {
      recipe: {
        id: 'recipe-1',
        ingredientsConnection: {
          edges: [row('rice-row', [])],
          pageInfo: {},
          totalCount: 1,
        },
      },
    },
  });

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

holdListsInReplica();

beforeEach(() => {
  mockHomeId = 'home-1';
  mockRestrictionsInPlay = true;
  holdHomes(
    [
      {
        id: 'home-1',
        name: 'Home',
        membershipId: ME.id,
        members: [
          {
            id: TANI.id,
            userId: 'u-tani',
            displayName: 'Tani',
            role: MembershipRole.Member,
          },
        ],
      },
    ],
    'u-me',
  );
});

describe('useRecipeDietaryAlerts', () => {
  it('flags each row and says some row is flagged', async () => {
    const { result } = renderHookWithApollo(
      () => useRecipeDietaryAlerts('recipe-1'),
      { operationMocks: [alertsMock().mock] },
    );

    await drainTimers();
    expect(result.current.check).toBe('checked');
    expect(result.current.flagged).toBe(true);
    expect(result.current.alertsFor('sauce-row')).toEqual([
      expect.objectContaining({
        memberName: 'Tani',
        state: DietaryAlertState.MayContain,
      }),
    ]);
    expect(result.current.alertsFor('rice-row')).toEqual([]);
  });

  // Under `errorPolicy: 'all'` an answer that comes with errors keeps its data
  // (a network failure drops it): never shown as a clean check.
  it('shows an answer that came with errors as possibly out of date', async () => {
    const answered = alertsMock().mock;
    const withErrors: typeof answered = {
      ...answered,
      result: {
        ...(answered.result as { data: Record<string, unknown> }),
        errors: [{ message: 'restrictions unavailable' }],
      },
    };
    const { result } = renderHookWithApollo(
      () => useRecipeDietaryAlerts('recipe-1'),
      { operationMocks: [withErrors] },
    );

    await drainTimers();
    expect(result.current.check).toBe('stale');
    expect(result.current.flagged).toBe(true);
  });

  it('checks nothing without a home', () => {
    mockHomeId = null;
    const { result } = renderHookWithApollo(
      () => useRecipeDietaryAlerts('recipe-1'),
      { operationMocks: [] },
    );

    expect(result.current.check).toBe('none');
    expect(result.current.flagged).toBe(false);
  });

  // Both queries cache the recipe's `ingredientsConnection`, whose first page a
  // write replaces: the alerts' write must leave the recipe's own read whole,
  // or the page falls to "not found".
  it('leaves the recipe readable once its alerts land', async () => {
    const recipeVars = {
      id: 'recipe-1',
      ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE,
    };
    const completed = completeMockedResponse({
      request: { query: GetRecipeDocument, variables: recipeVars },
      result: {
        data: {
          recipe: {
            __typename: 'Recipe',
            id: 'recipe-1',
            ingredientsConnection: {
              __typename: 'RecipeIngredientConnection',
              edges: ['bacon-row', 'sauce-row', 'satay-row', 'rice-row'].map(
                id => ({
                  __typename: 'RecipeIngredientEdge',
                  node: { __typename: 'RecipeIngredient', id },
                }),
              ),
              pageInfo: {
                __typename: 'PageInfo',
              },
              totalCount: 4,
            },
          },
        },
      },
    }).result as (vars: typeof recipeVars) => {
      data: Unmasked<GetRecipeQuery>;
    };
    const cache = seedCache([]);
    seedQuery(cache, {
      query: GetRecipeDocument,
      variables: recipeVars,
      data: completed(recipeVars).data,
    });

    const { result } = renderHookWithApollo(
      () => useRecipeDietaryAlerts('recipe-1'),
      { cache, operationMocks: [alertsMock().mock] },
    );
    await drainTimers();
    expect(result.current.check).toBe('checked');

    const recipe = cache.readQuery({
      query: GetRecipeDocument,
      variables: recipeVars,
    });
    expect(recipe?.recipe?.id).toBe('recipe-1');
    expect(recipe?.recipe?.ingredientsConnection.totalCount).toBe(4);
    expect(recipe?.recipe?.ingredientsConnection.edges).toHaveLength(4);
  });

  describe('whether restrictions apply', () => {
    const answeredWith = async (inPlay: boolean | null) => {
      mockRestrictionsInPlay = inPlay;
      const { result } = renderHookWithApollo(
        () => useRecipeDietaryAlerts('recipe-1'),
        { operationMocks: [cleanRecipeMock().mock] },
      );
      await drainTimers();
      expect(result.current.check).toBe('checked');
      return result.current;
    };

    it('is true while a restriction is in play', async () => {
      expect((await answeredWith(true)).restrictionsApply).toBe(true);
    });

    it('is true while it is not yet known whether one is', async () => {
      expect((await answeredWith(null)).restrictionsApply).toBe(true);
    });

    it('is false when no restriction anywhere can alert', async () => {
      expect((await answeredWith(false)).restrictionsApply).toBe(false);
    });
  });
});
