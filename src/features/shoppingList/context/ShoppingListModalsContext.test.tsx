'use no memo';

import { renderHook } from '@testing-library/react-native';

import {
  useShoppingListModalActions,
  useAnyShoppingListSheetVisible,
} from './ShoppingListModalsContext';

describe('ShoppingListModalsContext', () => {
  it('throws when the commands are read outside the provider', () => {
    expect(() => {
      renderHook(() => useShoppingListModalActions());
    }).toThrow('ShoppingListModalsContext is missing its provider');
  });

  // A component shared with screens that have no sheets reads this, so outside
  // the provider it answers "nothing is open" rather than throwing.
  it('reports no sheet open outside the provider', () => {
    const { result } = renderHook(() => useAnyShoppingListSheetVisible());
    expect(result.current).toBe(false);
  });
});
