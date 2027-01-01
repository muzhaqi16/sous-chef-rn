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
import { ListStatus } from '#graphql/generated/schemaTypes';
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

    const nothing = {
      canAddItems: false,
      canRemoveItems: false,
      canEditItems: false,
      canMarkPurchased: false,
      canEditList: false,
    };
    expect(result.current).toEqual({
      ...nothing,
      canPutAway: false,
      whenRestored: nothing,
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

  it.each([ListStatus.Completed, ListStatus.Archived])(
    'keeps a %s list’s items as they are, its food still put away and the list restored',
    status => {
      seedDevice(
        aShoppingList({ id: 'list-1', owner: { id: 'user-1', name: 'Me' } }),
      );
      const { result } = renderPermissions(
        { id: 'list-1', homeId: null, status },
        'user-1',
      );

      expect(result.current).toMatchObject({
        canAddItems: false,
        canRemoveItems: false,
        canEditItems: false,
        canMarkPurchased: false,
        canEditList: true,
        canPutAway: true,
        inArchive: true,
        whenRestored: {
          canAddItems: true,
          canRemoveItems: true,
          canEditItems: true,
          canMarkPurchased: true,
        },
      });
    },
  );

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
