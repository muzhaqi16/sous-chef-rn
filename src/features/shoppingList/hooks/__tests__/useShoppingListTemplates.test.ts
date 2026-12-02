import type { MockFor, MockPart } from '#/test-utils/apolloMockProvider';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  GetShoppingListTemplatesDocument,
  type GetShoppingListTemplatesQuery,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { useShoppingListTemplates } from '../useShoppingListTemplates';

type TemplateEdge = MockPart<
  NonNullable<
    GetShoppingListTemplatesQuery['me']
  >['shoppingListsConnection']['edges'][number]
>;

function buildTemplate(
  id: string,
  name: string,
  templateName: string | null,
  totalItems = 0,
): TemplateEdge {
  return {
    __typename: 'ShoppingListEdge',
    cursor: id,
    node: {
      __typename: 'ShoppingList',
      id,
      name,
      templateName,
      totalItems,
    },
  };
}

const templatesMock: MockFor<typeof GetShoppingListTemplatesDocument> = {
  request: {
    query: GetShoppingListTemplatesDocument,
    // No line limit: the picker asks for no lines (`copySource.ts`).
    variables: { first: 50 },
  },
  result: {
    data: {
      me: {
        __typename: 'User',
        id: 'user-1',
        shoppingListsConnection: {
          __typename: 'ShoppingListConnection',
          totalCount: 2,
          edges: [
            buildTemplate('tpl-1', 'Weekly Groceries', 'Weekly Staples', 12),
            buildTemplate('tpl-2', 'Party List', null, 5),
          ],
          pageInfo: {
            __typename: 'PageInfo',
            hasNextPage: false,
            endCursor: null,
          },
        },
      },
    },
  },
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useShoppingListTemplates', () => {
  it('returns each template with its saved name, falling back to the list name', async () => {
    const { result } = renderHookWithApollo(() => useShoppingListTemplates(), {
      operationMocks: [templatesMock],
    });

    await drainTimers();
    expect(result.current.templates).toHaveLength(2);

    expect(result.current.templates).toEqual([
      { id: 'tpl-1', displayName: 'Weekly Staples', totalItems: 12 },
      { id: 'tpl-2', displayName: 'Party List', totalItems: 5 },
    ]);
  });

  it('returns nothing when skipped', () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListTemplates({ skip: true }),
      { operationMocks: [templatesMock] },
    );

    expect(result.current.templates).toEqual([]);
  });
});
