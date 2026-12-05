import { useFragment } from '@apollo/client/react';
import { useAllHeldStores } from '#entities/store/heldStores';
import type { HeldStore } from '../utils/unlocatedStoreNamed';
import { useShoppingListDetails } from '#features/shoppingList/hooks/useShoppingListDetails';
import { UseHeldStores_StoreFragmentDoc } from './useHeldStores.generated';

/**
 * The stores the device holds without asking the API: its owners' stores and
 * those usual stores name, and the shop list `listId` is shopped at, once the
 * cache knows that shop's address.
 */
export function useHeldStores(listId: string | undefined): HeldStore[] {
  const held: HeldStore[] = useAllHeldStores();
  const { shoppingList } = useShoppingListDetails(listId);
  const targetStoreId = shoppingList?.targetStore?.id;
  const target = useFragment({
    fragment: UseHeldStores_StoreFragmentDoc,
    fragmentName: 'useHeldStores_store',
    from:
      targetStoreId && !held.some(store => store.id === targetStoreId)
        ? { __typename: 'Store', id: targetStoreId }
        : null,
  });
  return target.complete ? [...held, target.data] : held;
}
