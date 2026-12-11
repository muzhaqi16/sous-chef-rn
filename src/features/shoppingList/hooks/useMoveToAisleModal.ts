import { useState } from 'react';
import { knownAisle, type Aisle } from '#entities/shoppingList/domain/aisle';
import { useEditListLine } from '#features/shoppingList/offline/listWrites';
import { useListLine } from '#features/shoppingList/offline/useListLine';

/** The line the aisle picker is open for. */
export interface AisleLine {
  department: Aisle;
  /** Moved by a shopper, so it can go back under its item's aisle. */
  moved: boolean;
}

/**
 * Moves a line to another aisle through the line's own update. Local-first:
 * the line changes heading at once and keeps it through a restart while queued.
 */
export function useMoveToAisleModal() {
  const [lineId, setLineId] = useState<string | null>(null);
  const { moveToAisle } = useEditListLine();

  const current = useListLine(lineId);

  const close = () => setLineId(null);

  /** To `department`, or back under its item's aisle with null. */
  const moveTo = async (department: Aisle | null) => {
    if (!current) return;
    setLineId(null);
    await moveToAisle(current.id, department);
  };

  const line: AisleLine | null = current
    ? {
        department: knownAisle(current.storeDepartment),
        moved: current.storeDepartmentOverride !== null,
      }
    : null;

  return {
    visible: lineId !== null,
    line,
    openForItem: setLineId,
    close,
    moveTo,
  };
}
