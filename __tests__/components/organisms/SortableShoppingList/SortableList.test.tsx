import React from 'react';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { Text } from '#components/atoms/Text';
import { SortableShoppingList } from '#features/shoppingList/components/SortableShoppingList/SortableList';
import type { ShoppingListPermissionFlags } from '#features/shoppingList/domain/shoppingListPermissions';
import { ShoppingListPermissionsProvider } from '#features/shoppingList/context/ShoppingListPermissionsContext';

const EVERY_RIGHT: ShoppingListPermissionFlags = {
  canAddItems: true,
  canRemoveItems: true,
  canEditItems: true,
  canMarkPurchased: true,
  canEditList: true,
};

describe('SortableShoppingList', () => {
  // The list reads what the user may do from context and throws without it:
  // there is no prop to default, which is the point.
  it('shows its footer while it has no items', () => {
    renderOnDevice(
      <ShoppingListPermissionsProvider
        permissions={{
          ...EVERY_RIGHT,
          canPutAway: true,
          whenRestored: EVERY_RIGHT,
          inArchive: false,
          resolved: true,
        }}
      >
        <SortableShoppingList
          items={[]}
          onItemPress={jest.fn()}
          onTogglePurchase={jest.fn()}
          ListFooterComponent={<Text>No items</Text>}
        />
      </ShoppingListPermissionsProvider>,
    );

    expect(screen.getByText('No items')).toBeOnTheScreen();
  });
});
