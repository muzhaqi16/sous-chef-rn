import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLists,
  ownShoppingList,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { ListStatus } from '#graphql/generated/schemaTypes';
import { useShoppingListTemplates } from '../useShoppingListTemplates';

const template = (
  id: string,
  name: string,
  templateName: string | null,
  totalItems: number,
  updatedAt: string,
): ShoppingListNode => ({
  ...ownShoppingList(id, name),
  status: ListStatus.Template,
  templateName,
  totalItems,
  updatedAt,
});

holdListsInReplica();

describe('useShoppingListTemplates', () => {
  beforeEach(() => {
    landLists([
      template(
        'tpl-1',
        'Weekly Groceries',
        'Weekly Staples',
        12,
        '2026-12-02T00:00:00.000Z',
      ),
      template('tpl-2', 'Party List', null, 5, '2026-12-01T00:00:00.000Z'),
      ownShoppingList('list-1', 'This week'),
    ]);
  });

  it('returns each template with its saved name, falling back to the list name', () => {
    const { result } = renderHookWithApollo(() => useShoppingListTemplates(), {
      operationMocks: [],
    });

    expect(result.current.templates).toEqual([
      { id: 'tpl-1', displayName: 'Weekly Staples', totalItems: 12 },
      { id: 'tpl-2', displayName: 'Party List', totalItems: 5 },
    ]);
  });

  it('returns nothing when skipped', () => {
    const { result } = renderHookWithApollo(
      () => useShoppingListTemplates({ skip: true }),
      { operationMocks: [] },
    );

    expect(result.current.templates).toEqual([]);
  });
});
