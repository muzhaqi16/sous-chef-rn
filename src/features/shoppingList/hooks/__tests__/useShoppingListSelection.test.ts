import { act, renderHook } from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { useStore } from '#store';
import { useSelectedShoppingListId } from '#store/useAppStore';
import { useShoppingListSelection } from '../useShoppingListSelection';
import type { ListSummary } from '#entities/shoppingList/domain/shoppingList';

function createList(
  overrides: Partial<ListSummary> & { id: string },
): ListSummary {
  return {
    name: `List ${overrides.id}`,
    status: 'ACTIVE',
    completedAt: null,
    isDefault: false,
    totalItems: 0,
    completedItems: 0,
    homeId: null,
    home: null,
    ownerships: [],
    ...overrides,
  };
}

/** The person last chose `listId`, as the app keeps the choice. */
const selected = (listId: string) =>
  useStore.getState().setSelectedShoppingListId(listId);

/** The selection over the lists, and the list the app holds selected. */
const renderSelection = (
  lists: ListSummary[],
  archivedLists: ListSummary[] = [],
) =>
  renderHook(() => ({
    ...useShoppingListSelection(lists, archivedLists),
    held: useSelectedShoppingListId(),
  }));

describe('useShoppingListSelection', () => {
  it('auto-selects the default list when no selection exists', () => {
    const lists = [
      createList({ id: 'list-1' }),
      createList({ id: 'list-2', isDefault: true }),
      createList({ id: 'list-3' }),
    ];

    const { result } = renderSelection(lists);

    expect(result.current.held).toBe('list-2');
  });

  it('auto-selects the first list when no default flag exists', () => {
    const lists = [createList({ id: 'list-1' }), createList({ id: 'list-2' })];

    const { result } = renderSelection(lists);

    expect(result.current.held).toBe('list-1');
  });

  it('preserves valid existing selection', () => {
    selected('list-2');
    const lists = [
      createList({ id: 'list-1', isDefault: true }),
      createList({ id: 'list-2' }),
      createList({ id: 'list-3' }),
    ];

    const { result } = renderSelection(lists);

    expect(result.current.held).toBe('list-2');
    expect(result.current.currentListId).toBe('list-2');
  });

  it('returns currentListId from valid selection', () => {
    selected('list-2');
    const lists = [createList({ id: 'list-1' }), createList({ id: 'list-2' })];

    const { result } = renderSelection(lists);

    expect(result.current.currentListId).toBe('list-2');
  });

  it('selects the default list when the selected id is not in lists', () => {
    selected('deleted-list');
    const lists = [
      createList({ id: 'list-1' }),
      createList({ id: 'list-2', isDefault: true }),
    ];

    const { result } = renderSelection(lists);

    expect(result.current.held).toBe('list-2');
    expect(result.current.currentListId).toBe('list-2');

    // With no account, the lists on the phone are all there are to wait for.
    act(() => aDeviceProfile().land());
    act(() => selected('deleted-list'));

    expect(result.current.held).toBe('list-2');
  });

  it('shows the list with the isDefault flag before any selection', () => {
    const lists = [
      createList({ id: 'list-1' }),
      createList({ id: 'list-2', isDefault: true }),
    ];

    const { result } = renderSelection(lists);

    expect(result.current.currentList?.id).toBe('list-2');
  });

  it('shows the first list before any selection when none is default', () => {
    const lists = [createList({ id: 'list-1' }), createList({ id: 'list-2' })];

    const { result } = renderSelection(lists);

    expect(result.current.currentList?.id).toBe('list-1');
  });

  it('shows an archived list once picked, and never picks one itself', () => {
    const archived = createList({ id: 'list-9', status: 'COMPLETED' });
    const { result } = renderSelection([], [archived]);

    expect(result.current.held).toBeNull();
    expect(result.current.currentList).toBeUndefined();

    act(() => selected('list-9'));

    expect(result.current.held).toBe('list-9');
    expect(result.current.currentList?.id).toBe('list-9');
  });

  it('switches to a list picked by hand', () => {
    const lists = [
      createList({ id: 'list-1', isDefault: true }),
      createList({ id: 'list-2' }),
    ];
    const { result } = renderSelection(lists);

    act(() => {
      result.current.setSelectedShoppingListId('list-2');
    });

    expect(result.current.currentListId).toBe('list-2');
    expect(result.current.held).toBe('list-2');
  });

  it('returns currentList object matching currentListId', () => {
    selected('list-2');
    const lists = [
      createList({ id: 'list-1', name: 'Groceries' }),
      createList({ id: 'list-2', name: 'Weekly' }),
    ];

    const { result } = renderSelection(lists);

    expect(result.current.currentList?.name).toBe('Weekly');
  });
});
