import React from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { DataStateView } from '#components/organisms/DataStateView';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { ErrorState } from '#components/molecules/ErrorState';
import AddItemForm from '#features/catalog/ui/AddItemForm/AddItemForm';
import type { ScannedPack } from '#domain/items/suggestItemChanges';
import { useScannedItemEdit } from '#features/barcode/hooks/useScannedItemEdit';

interface SuggestEditFormProps {
  itemId: string;
  barcode?: string;
  format?: string;
  /** The scanned barcode's pack, when the lookup found its record. */
  scan?: ScannedPack;
  onClose: () => void;
}

/**
 * Edit sheet for a scanned catalog item. Separate so `useScannedItemEdit` gets a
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
  const { edit, failed, retry, submit, submitting } = useScannedItemEdit({
    itemId,
    scan,
    onDone: onClose,
  });

  // Without the snapshot there is nothing to diff against, so the form can't be
  // shown at all. Failing here has to say so — the alternative is a spinner that
  // never resolves and gives the user nothing to act on.
  // Before the form, the sheet's bar still closes it.
  const bar = (
    <SheetHeaderSlot>
      <SheetHeader title={t('labels.editItem')} onClose={onClose} />
    </SheetHeaderSlot>
  );

  if (failed) {
    return (
      <>
        {bar}
        <ErrorState
          title={t('suggestItemEdit.loadFailedTitle')}
          message={t('suggestItemEdit.loadFailedBody')}
          onRetry={retry}
          retryLabel={t('labels.tryAgain')}
          secondaryAction={{ label: t('labels.cancel'), onPress: onClose }}
          style={styles.error}
        />
      </>
    );
  }

  if (!edit) {
    return (
      <>
        {bar}
        <View style={styles.loading}>
          <DataStateView state="loading" onRetry={retry} />
        </View>
      </>
    );
  }

  // Reached from a scan result whose own flags were stale.
  if (edit.isReadOnly) {
    return (
      <>
        {bar}
        <ErrorState
          title={t('suggestItemEdit.readOnlyTitle')}
          message={t('suggestItemEdit.readOnlyBody')}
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
      mode={edit.mode}
      initialData={edit.initialData}
      onSubmit={submit}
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
