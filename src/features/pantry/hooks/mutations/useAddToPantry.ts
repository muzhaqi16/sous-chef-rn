import { useRef } from 'react';
import { findHeldPantryItemDuplicate } from '#entities/pantryItem/pantryItemData';
import { heldPantryLocations } from '#features/pantry/offline/useRowPantry';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { usePantryRestock } from '#features/pantry/hooks/usePantryRestock';
import { useUnitIndex } from '#entities/unit/unitData';
import { boughtAmountOf } from '#domain/stockAmount';
import type { SuggestionActions } from '#features/catalog/types';
import {
  heldStackOf,
  type PantryItemSuggestion,
} from '#features/pantry/domain/suggestions';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';

interface UseAddToPantryArgs {
  pantryId: string | undefined;
  /** The suggestions an added item leaves, and comes back to when refused. */
  suggestions: SuggestionActions;
  onItemAdded?: () => void;
  /**
   * A restock the server could not size: asks for the amount elsewhere, and
   * says whether it could.
   */
  onRestockNeedsAmount?: (pantryItemId: string, reason: string) => boolean;
}

/**
 * One tap adds an item to the pantry, or restocks the stack that already holds
 * it. The create is `usePantryIntake`, so a tap and the details form cannot
 * drift.
 */
export function useAddToPantry({
  pantryId,
  suggestions,
  onItemAdded,
  onRestockNeedsAmount,
}: UseAddToPantryArgs) {
  const { t } = useTranslation('pantry');
  // Each item's write until it settles: a second tap adds nothing.
  const pendingItemIds = useRef(new Set<string>());
  const intake = usePantryIntake(pantryId);
  const units = useUnitIndex();

  const { restock } = usePantryRestock(pantryId);

  /** The pantry's storage locations, read once with no watcher. */
  const readStorageLocations = () =>
    pantryId ? heldPantryLocations(pantryId) : [];

  /**
   * The held stack a one-tap restocks: the one in the unit it would be added
   * in, else the item's oldest in any unit. The restock counts the package in
   * that stack's own unit, so a weighed stack takes it at its size.
   */
  const findCachedDuplicate = (
    itemId: string,
    unitId: string | null | undefined,
  ) =>
    (unitId
      ? findHeldPantryItemDuplicate(pantryId, {
          itemId,
          unitId,
        })
      : null) ?? findHeldPantryItemDuplicate(pantryId, { itemId });

  /**
   * Restocks by one of the product, as the stack counts it. What it did is said
   * at the outcome, which a queued restock reaches at once: packages the server
   * cannot size ask for the amount.
   */
  const restockHeld = async (
    pantryItemId: string,
    item: { id: string; name: string },
  ) => {
    const outcome = await restock(pantryItemId, {
      bought: { count: 1, item: { source: { id: item.id }, name: item.name } },
      present: 'none',
    });
    if (outcome.status === 'rejected') {
      const { sizeRefusal } = outcome;
      if (sizeRefusal && onRestockNeedsAmount?.(pantryItemId, sizeRefusal)) {
        return;
      }
      suggestions.putBack(item.id);
      toastService.error(sizeRefusal ?? t('addToPantry.restockFailed'));
      return;
    }
    suggestions.settle(item.id);
    onItemAdded?.();
  };

  /**
   * Adds one of a catalog item, in `unitId` where that unit counts, else one
   * package: a stack held by weight or volume takes it at its size.
   */
  const addNew = async (
    item: { id: string; name: string },
    unitId: string | null | undefined,
    refusedText: string,
  ) => {
    const unit = unitId ? units.get(unitId) : undefined;
    const outcome = await intake.addItem(item.name, {
      item: { id: item.id },
      amount: boughtAmountOf(1, {
        heldUnit: unit ? { id: unit.id, type: unit.type } : null,
      }),
    });
    if (outcome.status === 'rejected') {
      // The add was already said; correct it.
      suggestions.putBack(item.id);
      toastService.error(refusedText);
      return;
    }
    suggestions.settle(item.id);
    onItemAdded?.();
  };

  const addOnce = async (
    item: { id: string; name: string },
    unitId: string | null | undefined,
    {
      namedStackId,
      refusedText,
    }: { namedStackId: string | null; refusedText: string },
  ) => {
    if (!pantryId || pendingItemIds.current.has(item.id)) return;
    pendingItemIds.current.add(item.id);
    // Off the suggestion lists at once; a refusal puts back exactly this.
    suggestions.takeOut(item.id);

    // The pantry answers "do I already stock this?" itself: the server would
    // refuse the create, and offline it is never asked. A stack this device
    // does not hold is the one the suggestion names; one neither knows of is
    // joined by the server, as the add is forced.
    const heldId =
      findCachedDuplicate(item.id, unitId)?.existingPantryItemId ??
      namedStackId;
    if (heldId) await restockHeld(heldId, item);
    else await addNew(item, unitId, refusedText);
    pendingItemIds.current.delete(item.id);
  };

  return {
    readStorageLocations,
    /** Adds an item the catalog search found. */
    addFound: (item: {
      id: string;
      name: string;
      defaultUnit?: { id: string } | null;
    }) =>
      addOnce(item, item.defaultUnit?.id, {
        namedStackId: null,
        refusedText: t('errors.addItemFailedRetry'),
      }),
    /** Adds an item the sheet suggests. */
    addSuggested: (row: PantryItemSuggestion) =>
      addOnce({ id: row.itemId, name: row.name }, row.defaultUnitId, {
        namedStackId: heldStackOf(row),
        refusedText: t('errors.addItemFailed'),
      }),
  };
}
