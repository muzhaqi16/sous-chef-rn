import { useState } from 'react';
import { knownAisle, type Aisle } from '#entities/shoppingList/domain/aisle';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import type { UpdateRowInputs } from '#entities/shoppingList/localWrites';
import { useTranslation } from '#i18n';
import { updateShoppingListItemWrite } from '#features/shoppingList/offline/localWrites';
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
  const { t } = useTranslation();
  const [lineId, setLineId] = useState<string | null>(null);

  const updateLine = useLocalWrite(updateShoppingListItemWrite, {
    fallback: t('shoppingListScreens.serverNotUpdated', {
      action: t('shoppingListScreens.updated'),
    }),
  });

  const current = useListLine(lineId);

  const close = () => setLineId(null);

  /** To `department`, or back under its item's aisle with null. */
  const moveTo = async (department: Aisle | null) => {
    if (!current) return;
    setLineId(null);

    const inputs: UpdateRowInputs = {
      fields: {
        storeDepartment: department ?? current.item?.storeDepartment ?? 'OTHER',
        storeDepartmentOverride: department,
      },
    };
    await updateLine.send(
      {
        input: {
          id: current.id,
          version: current.version,
          storePrefs: { storeDepartmentOverride: department },
        },
      },
      inputs,
    );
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
