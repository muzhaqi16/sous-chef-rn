// "Not yet known" must not read as "allowed".
//
// The detail query is undefined for the first frames and STAYS undefined when it
// errors or the list is served from a cache that never held the permission data
// — so a default of all-allowed hands a viewer the add bar, swipe-to-delete and
// reorder, and offline those writes are queued and refused later.

import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { useShoppingListPermissions } from '#features/shoppingList/hooks/useShoppingListPermissions';

const renderPermissions = (
  listDetails: Parameters<typeof useShoppingListPermissions>[0],
  userId?: string,
) => renderHookOnDevice(() => useShoppingListPermissions(listDetails, userId));

describe('useShoppingListPermissions', () => {
  it.each([
    ['undefined', undefined],
    ['null', null],
  ])('offers nothing while the answer is %s', (_label, listDetails) => {
    const { result } = renderPermissions(listDetails);

    expect(result.current).toEqual({
      canAddItems: false,
      canRemoveItems: false,
      canEditItems: false,
      canMarkPurchased: false,
      canEditList: false,
      resolved: false,
      inArchive: false,
    });
  });

  it('resolves once the list details are there', () => {
    const { result } = renderPermissions(
      { id: 'list-1', homeId: null },
      'user-1',
    );

    expect(result.current.resolved).toBe(true);
  });

  it("follows a change to the viewer's collaborator permissions", async () => {
    const sharedWithMe = (canEditItems: boolean) =>
      aShoppingList({
        id: 'list-1',
        collaborators: [{ personId: 'user-1', canEditItems }],
      });
    seedDevice(sharedWithMe(false));
    const { result } = renderPermissions(
      { id: 'list-1', homeId: null },
      'user-1',
    );
    expect(result.current.canEditItems).toBe(false);

    await act(async () => {
      seedDevice(sharedWithMe(true));
      await Promise.resolve();
    });

    expect(result.current.canEditItems).toBe(true);
  });
});
