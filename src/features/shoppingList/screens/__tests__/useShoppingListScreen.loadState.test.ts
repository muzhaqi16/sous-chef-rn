/**
 * `isLoadingInitial` says a read is still on its way, nothing else. It is
 * measured on the rows the list would render, so a search matching none of
 * the held lines reads as "nothing matched", never as loading.
 */
import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import { useStore } from '#store';
import { useShoppingListScreen } from '../useShoppingListScreen';

const ME = anAccount({ id: 'user-1' });

/** Groceries, the person's default list, holding `count` lines to buy. */
const groceries = (count: number) =>
  aShoppingList({
    id: 'list-1',
    name: 'Groceries',
    isDefault: true,
    owner: { id: 'user-1', name: 'Me' },
    lines: Array.from({ length: count }, (_, i) =>
      aListLine({ id: `line-${i}`, name: `Item ${i}` }),
    ),
  });

const renderScreen = (seed = [ME, groceries(12)]) =>
  renderHookOnDevice(() => useShoppingListScreen(), { seed }).result;

describe('useShoppingListScreen isLoadingInitial', () => {
  it('is false when a search excludes every held line', () => {
    const shown = renderScreen();

    act(() => {
      shown.current.actions.setSearchQuery('zzz');
    });

    expect(shown.current.state.unpurchasedItems).toEqual([]);
    expect(shown.current.state.isLoadingInitial).toBe(false);
  });

  // No list is chosen yet, so no lines are asked for: the lists alone load.
  it('is true while the lists are still on their way, on a first launch', () => {
    useStore.setState({ selectedShoppingListId: null });
    const shown = renderScreen([ME]);

    expect(shown.current.state.isLoadingInitial).toBe(true);
  });

  it('is false once lines are on screen', () => {
    const shown = renderScreen();

    expect(shown.current.state.unpurchasedItems).toHaveLength(12);
    expect(shown.current.state.isLoadingInitial).toBe(false);
  });

  it('is false for a list that holds nothing', () => {
    const shown = renderScreen([ME, groceries(0)]);

    expect(shown.current.state.isLoadingInitial).toBe(false);
  });
});
