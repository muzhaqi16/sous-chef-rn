import { act } from '@testing-library/react-native';
import { GraphQLError } from 'graphql';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { drained } from '#/test-utils/drainTimers';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import { AddedContext, ErrorCode } from '#graphql/generated/schemaTypes';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { useAddShoppingRows, type AddedBatch } from '../useAddShoppingRows';

const items = [{ id: 'sli-1', item: { inline: { name: 'Milk' } } }];

/** Adds the one line and records how each batch was reported. */
const addAnswered = async (answer: MockedResponse) => {
  const reported: AddedBatch<(typeof items)[number]>[] = [];
  const { result } = renderHookWithApollo(() => useAddShoppingRows(), {
    operationMocks: [answer],
  });
  await drained(() =>
    result.current
      .addRows(
        'list-1',
        items,
        () => null,
        'Not added',
        batch => reported.push(batch),
      )
      .catch(() => undefined),
  );
  return reported;
};

// One batch, as it ended: a surface counting refusals counts each once.
describe('useAddShoppingRows reports a batch once', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('when the server refuses it as a payload member', async () => {
    const reported = await addAnswered(
      recordMock(AddItemToShoppingListDocument, {
        data: {
          addItemsToShoppingList: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
          },
        },
      }).mock,
    );

    expect(reported).toHaveLength(1);
    expect(reported[0]).toMatchObject({ failed: true, answer: null });
  });

  it('when the answer carries a top-level error', async () => {
    const reported = await addAnswered({
      request: { query: AddItemToShoppingListDocument, variables: () => true },
      result: {
        errors: [
          new GraphQLError('Refused', {
            extensions: { code: ErrorCode.Forbidden },
          }),
        ],
      },
    });

    expect(reported).toHaveLength(1);
    expect(reported[0]?.failed).toBe(true);
  });

  it('when the send fails', async () => {
    const reported = await addAnswered(
      recordMock(AddItemToShoppingListDocument, {
        error: new Error('Network request failed'),
      }).mock,
    );

    expect(reported).toHaveLength(1);
    expect(reported[0]?.failed).toBe(true);
  });

  it('when it lands', async () => {
    const reported = await addAnswered(
      recordMock(AddItemToShoppingListDocument, {
        data: {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
          },
        },
      }).mock,
    );

    expect(reported).toHaveLength(1);
    expect(reported[0]?.failed).toBe(false);
  });
});

/** Six tomatoes for a planned meal, by their catalog item and unit. */
const PLANNED: NewListLine = {
  id: 'line-1',
  name: 'Tomatoes',
  itemId: 'item-1',
  unitId: 'unit-1',
  quantity: 6,
  source: {
    mealPlanId: 'plan-1',
    mealPlanItemId: 'meal-1',
    recipeId: 'recipe-1',
    recipeIngredientId: 'ingredient-1',
  },
};

/** Adding to the Weekly list, which holds bread, beside its lines to buy. */
function addingToWeekly(server: EdgeServer) {
  const { result } = renderHookOnDevice(
    () => ({
      ...useAddShoppingRows(),
      lines: usePaginatedShoppingItems({
        listId: 'list-1',
      }).state.unpurchased.items.map(line => line.itemName),
    }),
    {
      seed: [
        anAccount({ id: 'u1' }),
        aShoppingList({
          id: 'list-1',
          name: 'Weekly',
          lines: [aListLine({ id: 'line-0', name: 'Bread' })],
        }),
      ],
      link: server.link,
    },
  );
  return result;
}

describe('adding lines in the app’s values to a list', () => {
  it('sends each with the plan it came from, and shows it at once', async () => {
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: null,
    });
    const adding = addingToWeekly(server);

    const refused = await act(() =>
      adding.current.addLines('list-1', [PLANNED], 'Not added'),
    );

    expect(refused).toBeNull();
    expect(server.requestsFor(AddItemToShoppingListDocument)).toMatchObject([
      {
        input: {
          shoppingListId: 'list-1',
          items: [
            {
              id: 'line-1',
              item: { itemId: 'item-1' },
              quantity: 6,
              recipeContext: {
                mealPlanId: 'plan-1',
                mealPlanItemId: 'meal-1',
                recipeId: 'recipe-1',
                recipeIngredientId: 'ingredient-1',
                addedContext: AddedContext.FromMealPlan,
              },
            },
          ],
        },
      },
    ]);
    expect(adding.current.lines).toEqual(['Tomatoes', 'Bread']);
  });

  it('takes back the lines a refused batch carried, and hands back why', async () => {
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
      },
    });
    const adding = addingToWeekly(server);

    const refused = await act(() =>
      adding.current.addLines('list-1', [PLANNED], 'Not added'),
    );

    expect(refused).toMatchObject({ code: ErrorCode.Forbidden });
    expect(adding.current.lines).toEqual(['Bread']);
  });
});
