import { useState } from 'react';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import type { SheetLine } from '#entities/shoppingList/domain/listLine';
import type { DataState } from '#hooks/app/useDataState';
import { useLazyHomeData } from '#features/home/hooks/useLazyHomeData';
import { useSelectedHomeId } from '#store/useAppStore';
import {
  initialMoveTarget,
  moveTargets,
  type MoveTarget,
} from '#features/shoppingList/domain/moveTargets';
import type { MoveToPantryInput } from '#features/shoppingList/domain/moveToPantry';
import { useMoveToPantry } from './useMoveToPantry';
import type { StoreCorrecting } from './useStoreCorrection';

const t = translateIn('shoppingList');

export interface UseMoveToPantryModalOptions {
  currentListId: string | undefined;
  items: readonly SheetLine[];
  correctStore: StoreCorrecting['correct'];
}

export interface UseMoveToPantryModalResult {
  visible: boolean;
  /** The line the modal reads from its row, not the line itself. */
  selectedItemId: string | null;
  pantries: readonly MoveTarget[];
  pantriesState: DataState;
  retryPantries: () => void;
  selectedPantryId: string | null;
  /** Lazy-loads the pantry list on first open. */
  openForItem: (itemId: string) => void;
  close: () => void;
  /** Resolves true once the move is applied or queued; a refused store moves nothing. */
  confirm: (input: MoveToPantryInput) => Promise<boolean>;
}

/**
 * The modal reads the line from its row, so only its id is held here and an
 * edit to it reaches the open modal.
 */
export function useMoveToPantryModal(
  options: UseMoveToPantryModalOptions,
): UseMoveToPantryModalResult {
  const { currentListId, items, correctStore } = options;

  const [visible, setVisible] = useState(false);
  // Kept when the sheet closes, which shows it until it has slid out.
  const [selectedItem, setSelectedItem] = useState<SheetLine | null>(null);

  const {
    homes,
    selectedPantryId: globalPantryId,
    isLoaded: homeDataLoaded,
    pantriesState,
    fetchHomeData,
    retry,
  } = useLazyHomeData();
  const selectedHomeId = useSelectedHomeId();

  const targets = moveTargets(homes, selectedHomeId);
  const pantries = targets.status === 'ready' ? targets.pantries : [];
  const selectedPantryId = initialMoveTarget(pantries, globalPantryId ?? null);

  const close = () => setVisible(false);

  const { moveToPantry } = useMoveToPantry({ currentListId, onSuccess: close });

  const openForItem = (itemId: string) => {
    if (!homeDataLoaded) {
      fetchHomeData();
    }

    // `targets` and `homeDataLoaded` are this render's values: the requested
    // homes land on a later render, so the alert lands on the second open.
    if (homeDataLoaded && targets.status === 'noPantry') {
      alertService.alert(
        t('moveToPantry.noPantryTitle'),
        t('moveToPantry.noPantryBody'),
        [{ text: t('labels.ok') }],
      );
      return;
    }
    if (homeDataLoaded && targets.status === 'notAllowed') {
      alertService.alert(
        t('moveToPantry.cannotAddTitle'),
        t('moveToPantry.cannotAddBody', { home: targets.homeName }),
        [{ text: t('labels.ok') }],
      );
      return;
    }

    const item = items.find(i => i.id === itemId);
    if (item) {
      setSelectedItem(item);
      setVisible(true);
    }
  };

  const confirm = async ({ correctedStore, ...input }: MoveToPantryInput) => {
    if (!selectedItem) return false;
    if (
      correctedStore &&
      !(await correctStore([selectedItem.id], correctedStore))
    ) {
      return false;
    }
    // The pantry row shown until the server answers is built from the line's
    // item and unit. A line gone since is the server's to refuse, and say so.
    const item = items.find(i => i.id === selectedItem.id) ?? selectedItem;
    return moveToPantry(item, input);
  };

  return {
    visible,
    selectedItemId: selectedItem?.id ?? null,
    pantries,
    pantriesState: targets.status === 'ready' ? 'ready' : pantriesState,
    retryPantries: () => {
      void retry();
    },
    selectedPantryId,
    openForItem,
    close,
    confirm,
  };
}
