import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { DataStateView } from '#components/organisms/DataStateView';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { ErrorState } from '#components/molecules/ErrorState';
import AddItemForm from '#features/catalog/ui/AddItemForm/AddItemForm';
import type { AddItemSubmitPayload } from '#features/catalog/types';
import { useItemForEdit } from '#features/catalog/hooks/useItemForEdit';
import { useSuggestItemEdit } from '#features/catalog/hooks/useSuggestItemEdit';
import {
  buildInitialDataFromSnapshot,
  withScannedPack,
  type ScannedPack,
} from '#domain/items/suggestItemChanges';
import { writesItemDirectly } from '#domain/itemWriteAccess';
import type { Seen } from '#domain/seen';
import { presentFailure } from '#utils/errors/presentFailure';

interface SuggestEditFormProps {
  itemId: string;
  barcode?: string;
  format?: string;
  /** The scanned barcode's pack, when the lookup found its record. */
  scan?: ScannedPack;
  onClose: () => void;
}

/**
 * Edit sheet for a scanned catalog item. Separate so `useItemForEdit` gets a
 * real id unconditionally and AddItemForm mounts only once the snapshot is in:
 * react-hook-form reads `defaultValues` on mount, so prefilling later is inert.
 */
export const SuggestEditForm: React.FC<SuggestEditFormProps> = ({
  itemId,
  barcode,
  format,
  scan,
  onClose,
}) => {
  const { t } = useTranslation('barcode');
  const { t: tCatalog } = useTranslation('catalog');
  const { snapshot, loading, error, refetch } = useItemForEdit(itemId);
  const { submitEdit, loading: submitting } = useSuggestItemEdit();
  // The item as the form opened on it. The snapshot is live, so a write that
  // lands while the sheet is open must not stand in for what the user saw.
  const [opened, setOpened] = useState<Seen | null>(null);
  if (snapshot && opened === null) setOpened(snapshot.seen);

  // A suggestion from a scan corrects the pack the scan showed, so it opens on,
  // and is diffed against, that pack. A direct edit writes the item, and stays
  // on the item's own figures.
  const original =
    snapshot && scan && snapshot.canSuggest
      ? withScannedPack(snapshot, scan)
      : snapshot;

  const handleSubmit = async (formData: AddItemSubmitPayload) => {
    if (!original) return;
    const result = await submitEdit(
      { ...original, seen: opened ?? original.seen },
      formData,
    );
    if (result.status === 'conflict') {
      // Refresh closes the sheet over a refetch, so it reopens on the latest;
      // Cancel keeps the user's edits in front of them.
      presentFailure(result.failure, {
        onConflictRefresh: () => {
          refetch();
          onClose();
        },
      });
      return;
    }
    // Keep the sheet open when there's nothing to send or the send failed, so
    // the user's edits survive and they can correct and retry.
    if (result.status !== 'failed' && result.status !== 'noChanges') {
      onClose();
    }
  };

  // Without the snapshot there is nothing to diff against, so the form can't be
  // shown at all. Failing here has to say so — the alternative is a spinner that
  // never resolves and gives the user nothing to act on.
  // Before the form, the sheet's bar still closes it.
  const bar = (
    <SheetHeaderSlot>
      <SheetHeader title={t('labels.editItem')} onClose={onClose} />
    </SheetHeaderSlot>
  );

  if (!snapshot && error && !loading) {
    return (
      <>
        {bar}
        <ErrorState
          title={tCatalog('suggestItemEdit.loadFailedTitle')}
          message={tCatalog('suggestItemEdit.loadFailedBody')}
          onRetry={refetch}
          retryLabel={t('labels.tryAgain')}
          secondaryAction={{ label: t('labels.cancel'), onPress: onClose }}
          style={styles.error}
        />
      </>
    );
  }

  if (!snapshot) {
    return (
      <>
        {bar}
        <View style={styles.loading}>
          <DataStateView state="loading" onRetry={refetch} />
        </View>
      </>
    );
  }

  // Neither write path is open — a PRIVATE item this user doesn't own. Catches
  // a scan result whose flags were stale; the form would only be rejected on
  // submit.
  if (!snapshot.canEdit && !snapshot.canSuggest) {
    return (
      <>
        {bar}
        <ErrorState
          title={tCatalog('suggestItemEdit.readOnlyTitle')}
          message={tCatalog('suggestItemEdit.readOnlyBody')}
          secondaryAction={{ label: t('labels.close'), onPress: onClose }}
          style={styles.error}
        />
      </>
    );
  }

  return (
    <AddItemForm
      barcode={barcode}
      format={format}
      mode={writesItemDirectly(snapshot) ? 'directEdit' : 'edit'}
      initialData={buildInitialDataFromSnapshot(original ?? snapshot)}
      onSubmit={handleSubmit}
      onClose={onClose}
      loading={submitting}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  loading: {
    paddingVertical: theme.spacing['3xl'],
    alignItems: 'center',
  },
  // ErrorState is flex:1 by default, which collapses inside the sheet's
  // scroll view.
  error: {
    flex: 0,
    paddingVertical: theme.spacing.xl,
  },
}));
