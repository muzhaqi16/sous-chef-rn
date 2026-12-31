import { useFreezeStack } from '#features/pantry/hooks/useFreezeStack';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { useStillGood } from '#features/pantry/hooks/useStillGood';
import { openFixCount } from '#store/accessors';

interface RowHandlers {
  handleConsumeItem: (itemId: string) => void;
  handleWasteItem: (itemId: string) => void;
  handleRestockItem: (itemId: string) => void;
  handleEditItem: (itemId: string) => void;
  /** Says what went, or why it did not, once it knows. */
  handleDeleteItem: (itemId: string) => unknown;
}

/**
 * What a row of any list of the pantry's food offers under its pulls, held to
 * what the person may do there.
 */
export function usePantryRowActions({
  handleConsumeItem,
  handleWasteItem,
  handleRestockItem,
  handleEditItem,
  handleDeleteItem,
}: RowHandlers) {
  const { canEditItems, canRemoveItems } = usePantryPermissions();
  const freezeStack = useFreezeStack();
  const askStillGood = useStillGood();

  return {
    ...(canEditItems && {
      onItemEdit: handleEditItem,
      onItemConsume: handleConsumeItem,
      onItemWaste: handleWasteItem,
      onItemRestock: handleRestockItem,
      onItemFixCount: openFixCount,
      onItemFreeze: (id: string) => {
        void freezeStack(id);
      },
      onItemStillGood: askStillGood,
    }),
    ...(canRemoveItems && {
      onItemDelete: (id: string) => {
        void handleDeleteItem(id);
      },
    }),
  };
}
