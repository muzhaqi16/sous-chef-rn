import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  aShoppingList,
  type ListCollaboratorSeed,
} from '#/test-utils/builders/shoppingList';
import { CollaboratorRole } from '#graphql/generated/schemaTypes';
import { useShoppingListDetails } from '../useShoppingListDetails';

const groceries = (collaborators: readonly ListCollaboratorSeed[] = []) =>
  aShoppingList({ id: 'list-1', name: 'Groceries', collaborators });

const renderDetails = (
  listId: string | undefined = 'list-1',
  seed = [groceries()],
) => renderHookOnDevice(() => useShoppingListDetails(listId), { seed });

describe('useShoppingListDetails', () => {
  it('reads the list, the people it is shared with, and that it is shared', () => {
    const { result } = renderDetails('list-1', [
      groceries([{ personId: 'alice', email: 'alice@example.com' }]),
    ]);

    expect(result.current.loading).toBe(false);
    expect(result.current.hasResult).toBe(true);
    expect(result.current.name).toBe('Groceries');
    expect(result.current.collaborators).toEqual([
      expect.objectContaining({ email: 'alice@example.com' }),
    ]);
    expect(result.current.isShared).toBe(true);
  });

  it('reads a list shared with no one as not shared', () => {
    const { result } = renderDetails();

    expect(result.current.name).toBe('Groceries');
    expect(result.current.isShared).toBe(false);
  });

  it('reads a list it does not hold as nothing, shared with no one', () => {
    const { result } = renderDetails('list-9');

    expect(result.current.shoppingList).toBeNull();
    expect(result.current.hasResult).toBe(false);
    expect(result.current.name).toBe('');
    expect(result.current.collaborators).toEqual([]);
    expect(result.current.isShared).toBe(false);
  });

  it("follows a collaborator's own edit", async () => {
    const { result } = renderDetails('list-1', [
      groceries([{ personId: 'alice', role: CollaboratorRole.Editor }]),
    ]);
    expect(result.current.collaborators[0]?.role).toBe(CollaboratorRole.Editor);

    await act(async () => {
      seedDevice(
        groceries([{ personId: 'alice', role: CollaboratorRole.Viewer }]),
      );
      await Promise.resolve();
    });

    expect(result.current.collaborators[0]?.role).toBe(CollaboratorRole.Viewer);
    expect(result.current.isShared).toBe(true);
  });
});
