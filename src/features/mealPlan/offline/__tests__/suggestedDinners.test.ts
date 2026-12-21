import { act } from '@testing-library/react-native';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { aPantry, aPantryItem } from '#/test-utils/builders/pantry';
import {
  aRecipe,
  theDismissedRecipes,
  theReviews,
  theSaves,
} from '#/test-utils/builders/recipe';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aRefusal, type AnswerOf } from '#/test-utils/builders/edgeServer';
import type { Seed } from '#/test-utils/builders/seed';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { useSuggestedDinners } from '../suggestedDinners';
import { DinnerSuggestionsDocument } from '../dinnerSuggestions.generated';

const TODAY = '2026-12-17';
const ME = 'user-1';

type Suggestion = NonNullable<
  AnswerOf<typeof DinnerSuggestionsDocument>['recipeSuggestions']
>[number];

/** A suggested dinner, stating nothing it is not given. */
const suggestion = (
  id: string,
  recipe: Partial<Suggestion['recipe']> = {},
  rest: Partial<Omit<Suggestion, 'recipe'>> = {},
): Suggestion => ({
  coveragePercent: 0,
  expiringStacks: [],
  ...rest,
  recipe: {
    id,
    name: `Dinner ${id}`,
    imageUrl: null,
    servings: 2,
    totalTimeMinutes: 30,
    statedCategory: 'MAIN_COURSE',
    catalogScore: null,
    likes: null,
    averageRating: null,
    totalReviews: 0,
    ingredientsConnection: { edges: [] },
    ...recipe,
  },
});

const suggestedDinners = (server: EdgeServer, seed: readonly Seed[] = []) => {
  const view = renderHookOnDevice(() => useSuggestedDinners(), {
    seed,
    link: server.link,
  });
  return act(() =>
    view.result.current({ userId: ME, homeId: 'h1', today: TODAY }),
  );
};

describe('the dinners the server suggests for a week', () => {
  it('asks for the best-rated dinners the home may eat, every ingredient read', async () => {
    const server = new EdgeServer().answers(DinnerSuggestionsDocument, {
      recipeSuggestions: [],
    });

    await suggestedDinners(server);

    expect(server.requestsFor(DinnerSuggestionsDocument)).toEqual([
      { first: 30, today: TODAY, homeId: 'h1', ingredientsFirst: 100 },
    ]);
  });

  it('reads each with its ratings, pantry cover, the held food about to expire, last plan and main ingredient', async () => {
    const server = new EdgeServer().answers(DinnerSuggestionsDocument, {
      recipeSuggestions: [
        suggestion(
          'curry',
          {
            catalogScore: 92,
            likes: 1800,
            averageRating: 4.5,
            totalReviews: 2,
            ingredientsConnection: {
              edges: [
                {
                  node: {
                    id: 'l1',
                    isOptional: true,
                    item: {
                      id: 'bacon',
                      storeDepartment: 'MEAT_SEAFOOD',
                      ancestors: [],
                    },
                  },
                },
                {
                  node: {
                    id: 'l2',
                    isOptional: false,
                    item: {
                      id: 'chicken-thigh',
                      storeDepartment: 'MEAT_SEAFOOD',
                      ancestors: [
                        { id: 'chicken', storeDepartment: 'MEAT_SEAFOOD' },
                      ],
                    },
                  },
                },
              ],
            },
          },
          {
            coveragePercent: 50,
            expiringStacks: [{ id: 's1' }, { id: 's2' }, { id: 's-gone' }],
          },
        ),
      ],
    });

    const read = await suggestedDinners(server, [
      aPantry({
        id: 'pantry-1',
        items: ['s1', 's2'].map(id =>
          aPantryItem({ id, item: { id: 'spinach' }, name: 'Spinach' }),
        ),
      }),
      aMealPlan({
        id: 'plan-1',
        meals: [
          aPlannedMeal({
            id: 'meal-1',
            plannedOn: '2026-12-10',
            recipe: { id: 'curry' },
          }),
        ],
      }),
    ]);

    expect(read).toEqual([
      {
        recipe: {
          id: 'curry',
          name: 'Dinner curry',
          imageUrl: null,
          servings: 2,
          totalTimeMinutes: 30,
        },
        category: 'MAIN_COURSE',
        catalogScore: 92,
        likes: 1800,
        averageRating: 4.5,
        totalReviews: 2,
        personalRating: null,
        ownReviewRating: null,
        isSaved: false,
        cookedCount: 0,
        lastCookedOn: null,
        lastPlannedOn: '2026-12-10',
        expiringItemNames: ['Spinach'],
        coverage: 0.5,
        mainKindId: 'chicken',
      },
    ]);
  });

  it('leaves a figure the catalog does not state unstated, to rank as neither good nor bad', async () => {
    const server = new EdgeServer().answers(DinnerSuggestionsDocument, {
      recipeSuggestions: [suggestion('plain', { statedCategory: null })],
    });

    expect(await suggestedDinners(server)).toEqual([
      expect.objectContaining({
        category: null,
        catalogScore: null,
        likes: null,
        averageRating: null,
      }),
    ]);
  });

  it('leaves out the saved ones, which the device reads from its own copy', async () => {
    const server = new EdgeServer().answers(DinnerSuggestionsDocument, {
      recipeSuggestions: [suggestion('saved'), suggestion('new')],
    });

    expect(
      (
        await suggestedDinners(server, [
          aRecipe({ id: 'saved' }),
          theSaves({ recipeId: 'saved' }),
        ])
      )?.map(dish => dish.recipe.id),
    ).toEqual(['new']);
  });

  it('leaves out those the device knows are never to be suggested, before the server hears of it', async () => {
    const server = new EdgeServer().answers(DinnerSuggestionsDocument, {
      recipeSuggestions: ['dismissed', 'reviewed', 'new'].map(id =>
        suggestion(id),
      ),
    });

    expect(
      (
        await suggestedDinners(server, [
          aRecipe({ id: 'reviewed' }),
          theDismissedRecipes(ME, 'dismissed'),
          theReviews({
            id: 'review-1',
            recipeId: 'reviewed',
            author: { id: ME },
            rating: 2,
          }),
        ])
      )?.map(dish => dish.recipe.id),
    ).toEqual(['new']);
  });

  it.each([
    [
      'cannot answer',
      new EdgeServer().fails(
        DinnerSuggestionsDocument,
        new Error('Network request failed'),
      ),
    ],
    [
      'answers beside a failure',
      new EdgeServer().answers(
        DinnerSuggestionsDocument,
        { recipeSuggestions: [suggestion('curry')] },
        { errors: [aRefusal(TopLevelErrorCode.InternalServerError)] },
      ),
    ],
  ])('is unread when the server %s', async (_, server) => {
    expect(await suggestedDinners(server)).toBeNull();
  });
});
