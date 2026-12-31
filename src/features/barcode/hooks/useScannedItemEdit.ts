import { useState } from 'react';
import type { AddItemFormMode } from '#features/catalog/domain/itemForm';
import { useItemForEdit } from '#features/catalog/hooks/useItemForEdit';
import { useSuggestItemEdit } from '#features/catalog/hooks/useSuggestItemEdit';
import type { AddItemSubmitPayload } from '#features/catalog/types';
import { isReadOnlyItem, writesItemDirectly } from '#domain/itemWriteAccess';
import {
  buildInitialDataFromSnapshot,
  withScannedPack,
  type EditableItemSnapshot,
  type ScannedPack,
} from '#domain/items/suggestItemChanges';
import type { Seen } from '#domain/seen';
import { presentFailure } from '#utils/errors/presentFailure';

interface ScannedItemEditOptions {
  itemId: string;
  /** The scanned barcode's pack, when the lookup found its record. */
  scan: ScannedPack | undefined;
  /** The edit is over: sent, or refreshed to be opened again on the latest. */
  onDone: () => void;
}

const modeFor = (item: EditableItemSnapshot): AddItemFormMode =>
  writesItemDirectly(item) ? 'directEdit' : 'edit';

/** An edit of a scanned catalog item: what it opens on, and its save. */
export function useScannedItemEdit({
  itemId,
  scan,
  onDone,
}: ScannedItemEditOptions) {
  const { snapshot, loading, error, refetch } = useItemForEdit(itemId);
  const { submitEdit, loading: submitting } = useSuggestItemEdit();
  // The item as the form opened on it. The snapshot is live, so a write that
  // lands while the edit is open must not stand in for what the user saw.
  const [opened, setOpened] = useState<Seen | null>(null);
  if (snapshot && opened === null) setOpened(snapshot.seen);

  // A suggestion from a scan corrects the pack the scan showed, so it opens on,
  // and is diffed against, that pack. A direct edit writes the item, and stays
  // on the item's own figures.
  const original =
    snapshot && scan && snapshot.canSuggest
      ? withScannedPack(snapshot, scan)
      : snapshot;

  const submit = async (formData: AddItemSubmitPayload) => {
    if (!original) return;
    const result = await submitEdit(
      { ...original, seen: opened ?? original.seen },
      formData,
    );
    if (result.status === 'conflict') {
      // Refresh is done over a refetch, so the edit reopens on the latest;
      // Cancel keeps the user's edits in front of them.
      presentFailure(result.failure, {
        onConflictRefresh: () => {
          refetch();
          onDone();
        },
      });
      return;
    }
    // Not done when there's nothing to send or the send failed, so the user's
    // edits survive and they can correct and retry.
    if (result.status !== 'failed' && result.status !== 'noChanges') onDone();
  };

  return {
    /** Null until the item is read: without it there is nothing to diff against. */
    edit: original && {
      // Neither write path is open: a PRIVATE item this user doesn't own, whose
      // edit would only be rejected.
      isReadOnly: isReadOnlyItem(original),
      mode: modeFor(original),
      initialData: buildInitialDataFromSnapshot(original),
    },
    failed: !snapshot && !!error && !loading,
    retry: refetch,
    submit,
    submitting,
  };
}
