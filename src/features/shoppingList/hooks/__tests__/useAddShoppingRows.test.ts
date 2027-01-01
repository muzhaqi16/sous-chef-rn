import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aRefusal } from '#/test-utils/builders/edgeServer';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import type { NewListLine } from '#entities/shoppingList/domain/listLine';
import {
  AddedContext,
  CreateOutcome,
  ErrorCode,
} from '#graphql/generated/schemaTypes';
import { AddItemToShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { t } from '#i18n';
import { usePaginatedShoppingItems } from '../usePaginatedShoppingItems';
import { ADD_ITEMS_BATCH_LIMIT } from '../../offline/createShoppingListRow';
import { useAddShoppingRows, type AddedBatch } from '../useAddShoppingRows';

const items = [{ id: 'sli-1', item: { inline: { name: 'Milk' } } }];

/** Adds the one line and records how each batch was reported. */
const addAnswered = async (server: EdgeServer) => {
  const reported: AddedBatch[] = [];
  const { result } = renderHookOnDevice(() => useAddShoppingRows(), {
    link: server.link,
  });
  await act(async () => {
    await result.current
      .addRows(
        'list-1',
        items,
        () => null,
        'Not added',
        batch => reported.push(batch),
      )
      .catch(() => undefined);
  });
  return reported;
};

// One batch, as it ended: a surface counting refusals counts each once.
describe('useAddShoppingRows reports a batch once', () => {
  it('when the server refuses it as a payload member', async () => {
    const reported = await addAnswered(
      new EdgeServer().answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'ValidationError',
          code: ErrorCode.ValidationFailed,
        },
      }),
    );

    expect(reported).toEqual([{ refused: ['sli-1'], updated: 0 }]);
  });

  it.each([
    ['the answer carries a top-level error', aRefusal(ErrorCode.Forbidden)],
    ['the send fails', new Error('Network request failed')],
  ])('when %s', async (_, refusal) => {
    const reported = await addAnswered(
      new EdgeServer().fails(AddItemToShoppingListDocument, refusal),
    );

    expect(reported).toEqual([{ refused: ['sli-1'], updated: 0 }]);
  });

  it('when it lands, a line the list did not show before as added', async () => {
    const reported = await addAnswered(
      new EdgeServer().answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: [
            {
              index: 0,
              didSucceed: true,
              outcome: CreateOutcome.Merged,
              item: { id: 'sli-9' },
            },
          ],
        },
      }),
    );

    expect(reported).toEqual([{ refused: [], updated: 0 }]);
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
              quantity: { value: 6, unit: { id: 'unit-1' } },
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

  it('takes back only the line refused in a batch, and hands back its name and why', async () => {
    const server = new EdgeServer().answers(AddItemToShoppingListDocument, {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [
          {
            index: 0,
            didSucceed: true,
            outcome: CreateOutcome.Created,
            item: { id: 'line-1', itemName: 'Tomatoes' },
          },
          {
            index: 1,
            didSucceed: false,
            item: null,
            failure: { code: ErrorCode.NotFound },
          },
        ],
      },
    });
    const adding = addingToWeekly(server);
    const salsa = { id: 'line-2', name: 'Salsa', itemId: 'item-2' };

    const refused = await act(() =>
      adding.current.addLines('list-1', [PLANNED, salsa], 'Not added'),
    );

    expect(refused?.body).toBe(
      t('errors.refusedNamed', {
        names: 'Salsa',
        why: t('errors.notFoundGeneric'),
      }),
    );
    expect(adding.current.lines).not.toContain('Salsa');
  });

  it('names the lines refused beside a batch that failed whole', async () => {
    const lines = Array.from(
      { length: ADD_ITEMS_BATCH_LIMIT + 1 },
      (_, at): NewListLine => ({ id: `line-${at}`, name: `Food ${at}` }),
    );
    const server = new EdgeServer()
      .answers(AddItemToShoppingListDocument, {
        addItemsToShoppingList: {
          __typename: 'AddItemsToShoppingListPayload',
          results: lines.slice(0, ADD_ITEMS_BATCH_LIMIT).map((line, index) =>
            index === 1
              ? {
                  index,
                  didSucceed: false,
                  item: null,
                  failure: { code: ErrorCode.NotFound },
                }
              : {
                  index,
                  didSucceed: true,
                  outcome: CreateOutcome.Created,
                  item: { id: line.id, itemName: line.name },
                },
          ),
        },
      })
      .fails(AddItemToShoppingListDocument, aRefusal(ErrorCode.Forbidden), {
        when: ({ input }) => input.items.length === 1,
      });
    const adding = addingToWeekly(server);

    const refused = await act(() =>
      adding.current.addLines('list-1', lines, 'Not added'),
    );

    expect(refused?.code).toBe(ErrorCode.Forbidden);
    expect(refused?.body).toContain(
      t('errors.refusedNamed', {
        names: 'Food 1',
        why: t('errors.notFoundGeneric'),
      }),
    );
  });
});
