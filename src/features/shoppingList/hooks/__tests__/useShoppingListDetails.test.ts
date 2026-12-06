import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLists,
  listCollaborator,
  type ShoppingListNode,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { landListRows } from '#/test-utils/listRowSeed';
import { CollaboratorRole } from '#graphql/generated/schemaTypes';
import { useShoppingListDetails } from '../useShoppingListDetails';

holdListsInReplica();

const GROCERIES: ShoppingListNode = {
  __typename: 'ShoppingList',
  id: 'list-1',
  name: 'Groceries',
};

const renderDetails = (listId: string | undefined = 'list-1') =>
  renderHookWithApollo(() => useShoppingListDetails(listId), {
    operationMocks: [],
  });

describe('useShoppingListDetails', () => {
  it('reads the list, the people it is shared with, and that it is shared', () => {
    landLists([
      {
        ...GROCERIES,
        collaborators: [
          listCollaborator('alice', { email: 'alice@example.com' }),
        ],
      },
    ]);

    const { result } = renderDetails();

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(true);
    expect(result.current.name).toBe('Groceries');
    expect(result.current.collaborators).toEqual([
      expect.objectContaining({ email: 'alice@example.com' }),
    ]);
    expect(result.current.isShared).toBe(true);
  });

  it('reads a list shared with no one as not shared', () => {
    landLists([GROCERIES]);

    const { result } = renderDetails();

    expect(result.current.name).toBe('Groceries');
    expect(result.current.isShared).toBe(false);
  });

  it('reads a list it does not hold as nothing, shared with no one', () => {
    landLists([GROCERIES]);

    const { result } = renderDetails('list-9');

    expect(result.current.shoppingList).toBeNull();
    expect(result.current.hasResult).toBe(false);
    expect(result.current.name).toBe('');
    expect(result.current.collaborators).toEqual([]);
    expect(result.current.isShared).toBe(false);
  });

  // A role change lands only the collaborator's row: the list's stays the same.
  it("follows a collaborator's own edit", async () => {
    const alice = listCollaborator('alice', { role: CollaboratorRole.Editor });
    landLists([{ ...GROCERIES, collaborators: [alice] }]);
    const { result } = renderDetails();
    expect(result.current.collaborators[0]?.role).toBe(CollaboratorRole.Editor);

    await act(async () => {
      landListRows([
        {
          table: 'shopping_list_collaborator',
          row: {
            ...alice,
            version: 2,
            role: CollaboratorRole.Viewer,
            shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
          },
        },
      ]);
      await Promise.resolve();
    });

    expect(result.current.collaborators[0]?.role).toBe(CollaboratorRole.Viewer);
    expect(result.current.isShared).toBe(true);
  });
});
