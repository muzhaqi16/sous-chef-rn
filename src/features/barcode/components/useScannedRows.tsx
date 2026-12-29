import React, { useState } from 'react';
import { codeOf } from '#features/barcode/hooks/useListedProduct';
import type { useScanLookups } from '#features/barcode/hooks/useScanLookups';
import type { ListedProduct } from '#features/pantry/domain/scanList';
import type { useScanList } from '#features/pantry/hooks/useScanList';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { ScannedProductSheet } from './ScannedProductSheet';

/**
 * What the camera and the confirmation let a person do with a scanned product:
 * the handlers of its row, and the sheet the row opens.
 */
export function useScannedRows(
  pantryId: string | undefined,
  list: ReturnType<typeof useScanList>,
  { failed, retry }: ReturnType<typeof useScanLookups>,
) {
  const { t } = useTranslation('barcode');
  const { toSearchResults } = useAppNavigation();
  // Kept after closing, so the sheet animates out full.
  const [editing, setEditing] = useState<{
    id: string;
    isOpen: boolean;
  } | null>(null);
  const edited = list.rows.find(row => row.id === editing?.id) ?? null;
  const open = (id: string) => setEditing({ id, isOpen: true });

  const takeOut = (id: string, name: string) => {
    const putBack = list.takeOut(id);
    toastService.success(t('scanList.takenOut', { name }), {
      action: { label: t('labels.undo'), onPress: putBack },
    });
  };

  const openAbout = (row: ListedProduct) => {
    const code = codeOf(row);
    if (!code) return;
    toSearchResults({
      barcode: code.value,
      format: code.format,
      source: 'pantry',
      pantryId,
      isListed: true,
    });
  };

  const rowProps = (row: ListedProduct) => {
    const unanswered = row.barcodes
      .map(({ value }) => value)
      .filter(value => failed.has(value));
    return {
      row,
      pantryId,
      listState: list.storageState,
      hasFailed: unanswered.length > 0,
      onLookUpAgain: () => retry(unanswered),
      onOpen: () => open(row.id),
      onCount: (count: number) => list.setCount(row.id, count),
      onTakeOut: (name: string) => takeOut(row.id, name),
    };
  };

  return {
    rowProps,
    open,
    isEditing: !!editing?.isOpen,
    sheet: (
      <ScannedProductSheet
        visible={!!editing?.isOpen}
        row={edited}
        pantryId={pantryId}
        listState={list.storageState}
        onSave={(count, choices) => {
          if (edited) list.choose(edited.id, count, choices);
        }}
        onAbout={() => {
          if (edited) openAbout(edited);
        }}
        onClose={() =>
          setEditing(current => current && { ...current, isOpen: false })
        }
      />
    ),
  };
}
