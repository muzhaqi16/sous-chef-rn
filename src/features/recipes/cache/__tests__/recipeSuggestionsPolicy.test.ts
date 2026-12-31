import { makeCache } from '#apollo/cache';
import {
  RecipeSuggestionsDocument,
  type RecipeSuggestionsQuery,
} from '#features/recipes/hooks/useServerRecipeSuggestions.generated';
import type { MealType } from '#entities/mealPlan/domain/mealPlan';
import { seedQuery } from '#/test-utils/apolloMockProvider';

const ranking = (...ids: string[]): RecipeSuggestionsQuery => ({
  __typename: 'Query',
  recipeSuggestions: ids.map(id => ({
    __typename: 'RecipeSuggestion',
    coveragePercent: 50,
    missingIngredientCount: 0,
    usedIngredients: [],
    expiringStacks: [],
    dislikedFoods: [],
    recipe: {
      __typename: 'Recipe',
      version: 1,
      id,
      name: id,
      imageUrl: null,
      servings: 2,
      totalTimeMinutes: null,
      averageRating: null,
      likes: null,
    },
  })),
});

const idsIn = (data: RecipeSuggestionsQuery | null) =>
  data?.recipeSuggestions.map(suggestion => suggestion.recipe.id);

describe('Query.recipeSuggestions', () => {
  it('replaces a ranking with the next one for the same day, never merging', () => {
    const cache = makeCache();
    const variables = { first: 20, today: '2026-10-14' };

    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables,
      data: ranking('a', 'b'),
    });
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables,
      data: ranking('c'),
    });

    expect(
      idsIn(cache.readQuery({ query: RecipeSuggestionsDocument, variables })),
    ).toEqual(['c']);
  });

  it('keeps one ranking across days, so a new day reads the last', () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: { first: 20, today: '2026-10-14' },
      data: ranking('yesterday'),
    });
    const onDay = (today: string) =>
      idsIn(
        cache.readQuery({
          query: RecipeSuggestionsDocument,
          variables: { first: 20, today },
        }),
      );

    expect(onDay('2026-10-15')).toEqual(['yesterday']);

    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: { first: 20, today: '2026-10-15' },
      data: ranking('today'),
    });

    expect(onDay('2026-10-15')).toEqual(['today']);
  });

  it('keeps a ranking per home, and one for no home', () => {
    const cache = makeCache();
    const forHome = (homeId?: string) => ({
      first: 20,
      today: '2026-10-14',
      homeId,
    });
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: forHome('home-a'),
      data: ranking('a'),
    });
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: forHome('home-b'),
      data: ranking('b'),
    });
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: forHome(),
      data: ranking('every'),
    });

    const read = (homeId?: string) =>
      idsIn(
        cache.readQuery({
          query: RecipeSuggestionsDocument,
          variables: forHome(homeId),
        }),
      );
    expect(read('home-a')).toEqual(['a']);
    expect(read('home-b')).toEqual(['b']);
    expect(read()).toEqual(['every']);
  });

  it('keeps a ranking per meal, and one for any meal', () => {
    const cache = makeCache();
    const forMeal = (mealType?: MealType) => ({
      first: 20,
      today: '2026-10-14',
      homeId: 'home-a',
      mealType,
    });
    const read = (mealType?: MealType) =>
      idsIn(
        cache.readQuery({
          query: RecipeSuggestionsDocument,
          variables: forMeal(mealType),
        }),
      );
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: forMeal('BREAKFAST'),
      data: ranking('scones'),
    });

    expect(read()).toBeUndefined();

    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: forMeal(),
      data: ranking('lasagna'),
    });

    expect(read('BREAKFAST')).toEqual(['scones']);
    expect(read()).toEqual(['lasagna']);
  });

  it('keeps a screened ranking apart from the unscreened one for the same day and home', () => {
    const cache = makeCache();
    const unscreened = { first: 20, today: '2026-10-14', homeId: 'home-a' };
    const screened = { ...unscreened, shouldExcludeDietaryConflicts: true };
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: screened,
      data: ranking('shakshuka'),
    });

    expect(
      cache.readQuery({
        query: RecipeSuggestionsDocument,
        variables: unscreened,
      }),
    ).toBeNull();

    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: unscreened,
      data: ranking('peanut-noodles', 'shakshuka'),
    });

    expect(
      idsIn(
        cache.readQuery({
          query: RecipeSuggestionsDocument,
          variables: screened,
        }),
      ),
    ).toEqual(['shakshuka']);
  });

  it("answers nothing for a home it has no ranking for, not another home's", () => {
    const cache = makeCache();
    seedQuery(cache, {
      query: RecipeSuggestionsDocument,
      variables: { first: 20, today: '2026-10-14', homeId: 'home-a' },
      data: ranking('a'),
    });

    expect(
      cache.readQuery({
        query: RecipeSuggestionsDocument,
        variables: { first: 20, today: '2026-10-14', homeId: 'home-b' },
      }),
    ).toBeNull();
  });
});
