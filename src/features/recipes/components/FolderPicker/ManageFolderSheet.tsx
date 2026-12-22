import React from 'react';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { AppPressable } from '#components/atoms/AppPressable';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { StyleSheet } from 'react-native-unistyles';
import { Icon } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { FolderNameForm } from './FolderNameForm';

export interface ManageFolderSheetProps {
  visible: boolean;
  /** Runs once this sheet has finished closing, however it closed. */
  onDismiss: () => void;
  /** Folder currently being managed (drives the displayed name). */
  managingFolder: string | null;
  /** The other folders' names, which a rename may not take. */
  otherFolders: readonly string[];
  /** Called with the new name, trimmed and checked. */
  onRenameConfirm: (name: string) => void;
  /** Called once the person has agreed to the delete. */
  onDeleteConfirm: () => void;
  onClose: () => void;
  folderActionLoading: boolean;
  /** Whether rename is available (parent supplied an onRenameFolder). */
  canRename: boolean;
  /** Whether delete is available (parent supplied an onDeleteFolder). */
  canDelete: boolean;
}

/**
 * Rename / delete bottom sheet for a single folder. Presentational — the
 * parent {@link FolderPicker} owns all folder state and the rename/delete
 * orchestration; this component only renders the manage UI and forwards
 * intent via callbacks.
 */
export const ManageFolderSheet: React.FC<ManageFolderSheetProps> = ({
  visible,
  onDismiss,
  managingFolder,
  otherFolders,
  onRenameConfirm,
  onDeleteConfirm,
  onClose,
  folderActionLoading,
  canRename,
  canDelete,
}) => {
  const { t } = useTranslation();

  const askToDelete = () => {
    if (managingFolder === null) return;
    alertService.alert(
      t('labels.deleteNamed', { name: managingFolder }),
      t('folderPicker.deleteConfirmBody', { folder: t('labels.noFolder') }),
      destructiveConfirm(t('labels.delete'), onDeleteConfirm),
    );
  };

  return (
    <Sheet
      visible={visible}
      onDismiss={onDismiss}
      snapPoints={[]}
      enableDynamicSizing
      contentContainerStyle={styles.bottomSheetContent}
      header={
        <SheetHeader title={t('folderPicker.manageTitle')} onClose={onClose} />
      }
    >
      {/* Current folder name */}
      <View style={styles.currentFolderContainer}>
        <Icon name="folder-outline" size="sm" tone="primary" />
        <Text role="bodyStrong" tone="accent">
          {managingFolder}
        </Text>
      </View>

      {/* Rename Section */}
      {!!canRename && (
        <View>
          <SectionHeader variant="overline" style={styles.sectionLabel}>
            {t('labels.rename')}
          </SectionHeader>
          <FolderNameForm
            key={managingFolder ?? ''}
            initialName={managingFolder ?? ''}
            actionLabel={t('labels.rename')}
            placeholder={t('folderPicker.renamePlaceholder')}
            takenNames={otherFolders}
            busy={folderActionLoading}
            onSubmit={onRenameConfirm}
          />
        </View>
      )}

      {/* Delete Section */}
      {!!canDelete && (
        <View style={styles.deleteSection}>
          <AppPressable
            style={styles.deleteButton}
            onPress={askToDelete}
            disabled={folderActionLoading}
          >
            {folderActionLoading ? (
              <ThemedActivityIndicator size="small" />
            ) : (
              <Icon name="trash-outline" size="xsPlus" tone="error" />
            )}
            <Text role="bodyStrong" tone="danger">
              {t('folderPicker.deleteFolder')}
            </Text>
          </AppPressable>
          <Text
            role="caption"
            tone="secondary"
            align="center"
            style={styles.deleteDescription}
          >
            {t('folderPicker.deleteHint')}
          </Text>
        </View>
      )}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  bottomSheetContent: {
    paddingVertical: theme.spacing.mdPlus,
  },
  currentFolderContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.primaryLight,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
  },
  sectionLabel: {
    marginBottom: theme.spacing.sm,
  },
  deleteSection: {
    borderTopWidth: theme.borderWidth.hairline,
    borderTopColor: theme.colors.divider,
    paddingTop: theme.spacing.md,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
    paddingVertical: theme.spacing.md,
  },
  deleteDescription: {
    marginTop: theme.spacing.xs,
  },
}));
