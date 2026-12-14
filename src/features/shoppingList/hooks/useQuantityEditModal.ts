import { useState } from 'react';
import { Telemetry } from '#services/telemetry';
import { useTranslation } from '#i18n';
import { firstNonBlank } from '#domain/firstNonBlank';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { shownLineReading } from '#features/shoppingList/utils/lineReading';
import { unitLabel, type UnitLabelSource } from '#utils/formatQuantity';
import { useEditListLine } from '#features/shoppingList/offline/listWrites';
import { useListLine } from '#features/shoppingList/offline/useListLine';
import { useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

export interface QuantityEditItem {
  id: string;
  itemName: string;
  quantity: number;
  unitName: string | null;
  unitId: string | null;
  category: string | null;
  itemUnits: Array<{
    id: string;
    unit: UnitLabelSource;
    isDefault: boolean;
    isPreferred: boolean;
  }>;
}

export interface UseQuantityEditModalResult {
  visible: boolean;
  selectedItem: QuantityEditItem | null;
  isLoading: boolean;
  openForItem: (itemId: string) => void;
  close: () => void;
  save: (quantity: string, unitId: string | null) => Promise<void>;
}

/**
 * Only the line's id is held in state: the sheet shows the line as the device
 * holds it, so writes reach it while open, and opens on nothing it does not hold.
 */
export function useQuantityEditModal(): UseQuantityEditModalResult {
  const { t } = useTranslation();
  const { setQuantity } = useEditListLine();

  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const line = useListLine(selectedItemId);
  const units = useUnitIndex();

  // The sheet opens on the amount as the row reads it, and saves what is typed
  // in that unit; an untouched sheet saves nothing.
  const readingSystem = useReadingSystem();
  const shown = line ? shownLineReading(line, readingSystem) : null;
  const storedUnit = heldEntry(units, line?.unit);
  // A reading names its own unit, carried whole like the stored one.
  const shownUnit = shown
    ? { id: shown.unitId, unit: shown }
    : storedUnit && { id: storedUnit.id, unit: storedUnit };

  const selectedItem: QuantityEditItem | null = line
    ? {
        id: line.id,
        itemName: firstNonBlank(line.itemName) ?? t('labels.item'),
        quantity: shown?.value ?? line.quantity ?? 0,
        unitName:
          // As the sheet's chip reads it, so an untouched sheet saves nothing.
          firstNonBlank(unitLabel(shownUnit?.unit), line.unitName) ?? null,
        unitId: shownUnit?.id ?? null,
        category: firstNonBlank(line.category) ?? null,
        // The line holds no unit list: the shown unit is the only option.
        itemUnits: shownUnit
          ? [{ ...shownUnit, isDefault: true, isPreferred: true }]
          : [],
      }
    : null;

  const close = () => setSelectedItemId(null);

  const save = async (quantity: string, unitId: string | null) => {
    if (!selectedItem) return;
    const itemId = selectedItem.id;

    setIsLoading(true);
    const saved = await setQuantity(itemId, quantity, unitId);
    setIsLoading(false);

    // The sheet stays open on a failure, so what the user typed survives it.
    if (!saved) return;

    Telemetry.trackEvent('shopping_item_quantity_updated', {
      item_id: itemId,
      quantity,
    });
    setSelectedItemId(null);
  };

  return {
    visible: selectedItem !== null,
    selectedItem,
    isLoading,
    openForItem: setSelectedItemId,
    close,
    save,
  };
}
