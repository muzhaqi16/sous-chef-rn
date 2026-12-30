import { act } from '@testing-library/react-native';
import type { DocumentNode } from 'graphql';
import { makeCache } from '#apollo/cache';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  Diet,
  ReligiousDiet,
  RestrictionSeverity,
} from '#graphql/generated/schemaTypes';
import { RecipeSuggestionsDocument } from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import { CatalogRecipesByIngredientsDocument } from '#features/recipes/hooks/useCatalogDiscovery.generated';
import { UseRecipeMatches_RecipeFragmentDoc } from '#features/recipes/offline/recipeMatches.generated';
import { AddDietaryRestrictionDocument } from '#operations/user/user.generated';
import { heldReplicaWrites } from '#replica/heldReplica';
import type { PendingWrite } from '#replica/pendingWrite';
import { useStore } from '#store';
import {
  renderHookWithApollo,
  seedFragment,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { aHome } from '#/test-utils/builders/home';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  completeSeed,
  landListSeed,
  seedAccount,
} from '#/test-utils/scopeRowSeed';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { useScreenedAnswersFollowServer } from '#features/profile/hooks/useScreenedAnswersFollowServer';

const writes = () => {
  const held = heldReplicaWrites();
  if (!held) throw new Error('the replica is not open');
  return held;
};

/** A write as the queue sends it, its rows applied at once. */
function begun(
  document: DocumentNode,
  input: Record<string, unknown>,
  inputs: object,
): PendingWrite {
  const operationName = operationNameOf(document);
  const variables = { input };
  const write: PendingWrite = {
    id: 'write-1',
    operationName,
    document,
    variables,
    inputs: {
      ...inputs,
      ...writes().capture(operationName, variables, {
        given: {},
        cache: makeCache(),
      }),
    },
  };
  writes().begin(write);
  return write;
}

const restriction = (id: string, diet: Diet) => ({
  __typename: 'DietaryRestriction',
  id,
  createdAt: '2026-11-10T00:00:00.000Z',
  diet,
  intolerance: null,
  healthGoal: null,
  religiousDiet: null,
  item: null,
  severity: RestrictionSeverity.Preference,
  notes: null,
});

/** What Today, Recipes and the person's lists show, as the server screened it. */
function withScreenedAnswers() {
  const cache = makeCache();
  seedQuery(cache, {
    query: RecipeSuggestionsDocument,
    variables: {
      first: 20,
      today: '2026-11-10',
      homeId: 'home-1',
      shouldExcludeDietaryConflicts: true,
    },
    data: { recipeSuggestions: [] },
  });
  seedQuery(cache, {
    query: CatalogRecipesByIngredientsDocument,
    variables: { ingredientNames: ['milk'], first: 25 },
    data: {
      catalogRecipesByIngredients: { matches: [], isCatalogAvailable: true },
    },
  });
  seedFragment(cache, {
    fragment: UseRecipeMatches_RecipeFragmentDoc,
    variables: { pantryId: 'pantry-1', today: '2026-11-10' },
    data: {
      __typename: 'Recipe',
      id: 'recipe-1',
      pantryMatch: {
        __typename: 'RecipePantryMatch',
        servingsToCook: 4,
        shortIngredients: [],
        uncertainIngredients: [],
        expiredIngredients: [],
        untrackedBasics: [],
        hasDietaryConflict: false,
      },
    },
  });
  return cache;
}

const ALL = ['recipeSuggestions', 'catalogRecipesByIngredients', 'pantryMatch'];

const screened = (cache: ReturnType<typeof makeCache>) => {
  const { ROOT_QUERY, ...entities } = cache.extract();
  return [ROOT_QUERY, entities['Recipe:recipe-1']]
    .flatMap(entity => Object.keys(entity ?? {}))
    .map(key => key.replace(/[(:].*$/, ''))
    .filter(field => ALL.includes(field));
};

function following() {
  const cache = withScreenedAnswers();
  renderHookWithApollo(() => useScreenedAnswersFollowServer(), { cache });
  return cache;
}

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'member@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
  });
  seedAccount({ id: 'user-1', dietaryProfile: { religiousDiet: null } });
  landListSeed(restriction('held', Diet.Vegetarian));
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('what the server screened by the restrictions', () => {
  it('stays while an added restriction waits for the server', () => {
    const cache = following();

    act(() => {
      begun(
        AddDietaryRestrictionDocument,
        { id: 'minted', restrictionKind: { diet: Diet.Vegan } },
        { row: restriction('minted', Diet.Vegan) },
      );
    });

    expect(screened(cache)).toEqual(ALL);
  });

  it('goes once the server takes the restriction', () => {
    const cache = following();
    const write = begun(
      AddDietaryRestrictionDocument,
      { id: 'minted', restrictionKind: { diet: Diet.Vegan } },
      { row: restriction('minted', Diet.Vegan) },
    );

    act(() => {
      writes().confirm(
        write.id,
        completeSeed(write.document, write.variables, {
          addRestriction: {
            __typename: 'AddRestrictionPayload',
            dietaryRestriction: restriction('minted', Diet.Vegan),
          },
        }),
      );
    });

    expect(screened(cache)).toEqual([]);
  });

  it('goes when another device’s restriction lands', () => {
    const cache = following();

    act(() => {
      landListSeed(restriction('elsewhere', Diet.Vegan));
    });

    expect(screened(cache)).toEqual([]);
  });

  it('goes when a member shares a restriction with a home, and stays for another change to the homes', () => {
    const home = { id: 'home-1', name: 'Flat' };
    seedDevice(aHome(home));
    const cache = following();

    act(() => seedDevice(aHome({ ...home, name: 'Our flat' })));
    act(() => seedDevice(aHome({ id: 'home-2', name: 'Cabin' })));
    expect(screened(cache)).toEqual(ALL);

    act(() =>
      seedDevice(
        aHome({
          ...home,
          members: [
            {
              userId: 'user-2',
              name: 'Ana',
              restrictions: [{ id: 'diet-ana', diet: Diet.Vegan }],
            },
          ],
        }),
      ),
    );
    expect(screened(cache)).toEqual([]);
  });

  it('goes when the religious diet changes, and stays for another field', () => {
    const cache = following();

    act(() => {
      seedAccount({ id: 'user-1', defaultHomeId: 'home-2' });
    });
    expect(screened(cache)).toEqual(ALL);

    act(() => {
      seedAccount({
        id: 'user-1',
        dietaryProfile: { religiousDiet: ReligiousDiet.Halal },
      });
    });
    expect(screened(cache)).toEqual([]);
  });
});
