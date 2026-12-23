import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { RadioRow } from '#components/molecules/RadioRow';
import { FolderNameForm } from '#features/recipes/components/FolderPicker/FolderNameForm';

interface InlineFolderChooserProps {
  folders: string[];
  selectedFolder: string | null;
  onSelect: (folder: string | null) => void;
  /** Called with a trimmed, non-empty name. The caller owns the folder list. */
  onCreateFolder: (name: string) => void;
  /** Told the name typed and not created yet; blank once its row closes. */
  onDraftChange?: (name: string) => void;
}

/**
 * The folder section of a recipe sheet: pick one, or make one. Deliberately NOT
 * `molecules/FolderPicker`, which is a modal of its own — using it here would
 * stack a second sheet over the host. The create affordance keeps its own
 * open state and its form the draft; the caller hears about a folder only once
 * it has a name.
 */
export const InlineFolderChooser: React.FC<InlineFolderChooserProps> = ({
  folders,
  selectedFolder,
  onSelect,
  onCreateFolder,
  onDraftChange,
}) => {
  const { t } = useTranslation('recipes');
  const [showNewFolder, setShowNewFolder] = useState(false);

  const closeNewFolder = () => {
    setShowNewFolder(false);
    onDraftChange?.('');
  };

  const handleSelect = (folder: string | null) => {
    closeNewFolder();
    onSelect(folder);
  };

  const handleCreate = (name: string) => {
    closeNewFolder();
    onCreateFolder(name);
  };

  return (
    <View style={styles.container}>
      <SectionHeader variant="overline">{t('labels.folder')}</SectionHeader>

      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('labels.folder')}
        style={styles.folders}
      >
        {[null, ...folders].map(folder => {
          const isSelected =
            folder === null ? !selectedFolder : selectedFolder === folder;
          return (
            <RadioRow
              key={folder ?? 'no-folder'}
              selected={isSelected}
              onPress={() => handleSelect(folder)}
              style={[
                styles.folderOption,
                isSelected && styles.folderOptionSelected,
              ]}
            >
              <Text role="body" style={styles.folderOptionText}>
                {folder ?? t('labels.noFolder')}
              </Text>
            </RadioRow>
          );
        })}
      </View>

      {showNewFolder ? (
        <FolderNameForm
          label={t('labels.createNewFolder')}
          onSubmit={handleCreate}
          actionLabel={t('labels.create')}
          autoFocus
          onDraftChange={onDraftChange}
        />
      ) : (
        <AppPressable
          style={styles.newFolderButton}
          onPress={() => setShowNewFolder(true)}
        >
          <Icon name="add" size="xsPlus" tone="primary" />
          <Text role="bodyStrong" tone="accent">
            {t('labels.createNewFolder')}
          </Text>
        </AppPressable>
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    gap: theme.spacing.sm,
  },
  folders: {
    gap: theme.spacing.xs,
  },
  folderOption: {
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    gap: theme.spacing.sm,
  },
  folderOptionSelected: {
    backgroundColor: theme.colors.primaryLight,
  },
  folderOptionText: {
    flex: 1,
  },
  newFolderButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    gap: theme.spacing.sm,
  },
}));
