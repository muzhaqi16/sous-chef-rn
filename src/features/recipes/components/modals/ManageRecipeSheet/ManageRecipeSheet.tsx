import React, { useState } from 'react';
import { IconButton, iconTargetSlack } from '#components/atoms/IconButton';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import {
  ThemedActivityIndicator,
  ThemedTextInput,
} from '#components/atoms/themedComponents';
import { TagInput } from '#features/recipes/components/TagInput';
import { Text } from '#components/atoms/Text';
import { InlineFolderChooser } from '#features/recipes/components/InlineFolderChooser';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { SettingPressRow } from '#components/molecules/SettingPressRow';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { useOpening } from '#hooks/ui/useOpening';
import { MAX_SAVED_RECIPE_NOTE_LENGTH } from '#features/recipes/domain/savedNoteLimit';
import { alertService } from '#services/alertService';
import { destructiveConfirm } from '#services/destructiveConfirm';
import { defaultFolderFirst } from '#features/recipes/utils/folders';

export interface ManageRecipeSheetProps {
  visible: boolean;
  onClose: () => void;
  folders: string[];
  availableTags: string[];
  currentFolder?: string | null;
  currentTags?: readonly string[];
  currentNotes?: string | null;
  currentRating?: number | null;
  onUpdateFolder: (folder: string | null) => Promise<void>;
  onUpdateTags: (tags: string[]) => Promise<void>;
  onUpdateNotes: (notes: string) => Promise<void>;
  onUpdateRating: (rating: number | null) => Promise<void>;
  onRemove: () => Promise<void>;
  updating?: boolean;
  recipeName?: string;
}

type ManageRecipeContentProps = Omit<ManageRecipeSheetProps, 'visible'>;

/**
 * One opening. Each change saves as it is made through a local-first write,
 * so the folder, tags and rating read from the props, which hold it at once
 * and roll back on a refusal; only the notes and the tag being typed are held
 * here. They save as their field loses focus, which a close takes too.
 */
const ManageRecipeContent: React.FC<ManageRecipeContentProps> = ({
  onClose,
  folders,
  availableTags,
  currentFolder,
  currentTags = [],
  currentNotes,
  currentRating,
  onUpdateFolder,
  onUpdateTags,
  onUpdateNotes,
  onUpdateRating,
  onRemove,
  updating = false,
  recipeName,
}) => {
  const { t } = useTranslation('recipes');

  const notesField = useLabelledField({ label: t('manageRecipe.notes') });
  const [notes, setNotes] = useState(currentNotes ?? '');
  const [tagDraft, setTagDraft] = useState('');
  // Folders made here, listed before the write that creates them lands.
  const [localFolders, setLocalFolders] = useState<string[]>([]);
  // Removed: the fields losing focus as the sheet closes have no save to edit.
  const [removed, setRemoved] = useState(false);
  const selectedFolder = currentFolder ?? null;
  const rating = currentRating ?? null;

  const handleCreateFolder = async (name: string) => {
    setLocalFolders(prev => (prev.includes(name) ? prev : [...prev, name]));
    await onUpdateFolder(name);
  };

  const handleNotesBlur = async () => {
    if (!removed && notes !== (currentNotes ?? '')) {
      await onUpdateNotes(notes);
    }
  };

  const handleRatingPress = async (star: number) => {
    // Pressing the rating already set clears it.
    await onUpdateRating(rating === star ? null : star);
  };

  const handleRemove = () => {
    alertService.alert(
      t('manageRecipe.removeTitle'),
      t('manageRecipe.removeBody'),
      destructiveConfirm(t('labels.remove'), () => {
        setRemoved(true);
        void onRemove().then(onClose);
      }),
    );
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader title={t('manageRecipe.title')} onClose={onClose} />
      </SheetHeaderSlot>

      {!!recipeName && (
        <Text role="caption" tone="secondary" align="center" numberOfLines={1}>
          {recipeName}
        </Text>
      )}

      {/* Loading indicator */}
      {!!updating && (
        <View style={styles.updatingBanner}>
          <ThemedActivityIndicator size="small" />
          <Text role="label" tone="accent">
            {t('manageRecipe.updating')}
          </Text>
        </View>
      )}

      {/* Rating */}
      <View style={styles.field}>
        <SectionHeader variant="overline">
          {t('manageRecipe.yourRating')}
        </SectionHeader>
        <View style={styles.ratingContainer}>
          {[1, 2, 3, 4, 5].map(star => (
            <IconButton
              key={star}
              name={rating !== null && star <= rating ? 'star' : 'star-outline'}
              size="lg"
              tone={
                rating !== null && star <= rating ? 'rating' : 'textSecondary'
              }
              onPress={() => handleRatingPress(star)}
              accessibilityLabel={t('a11y.rateStars', { count: star })}
              disabled={updating}
            />
          ))}
          {rating !== null && (
            <Text role="caption" tone="secondary" style={styles.ratingText}>
              {t('manageRecipe.ratingFormat', { rating })}
            </Text>
          )}
        </View>
      </View>

      <InlineFolderChooser
        folders={defaultFolderFirst([...folders, ...localFolders])}
        selectedFolder={selectedFolder}
        onSelect={folder => {
          void onUpdateFolder(folder);
        }}
        onCreateFolder={folder => {
          void handleCreateFolder(folder);
        }}
      />

      {/* Tags */}
      <TagInput
        label={t('labels.tags')}
        tags={currentTags}
        onTagsChange={newTags => {
          if (!removed) void onUpdateTags(newTags);
        }}
        draft={tagDraft}
        onDraftChange={setTagDraft}
        suggestions={availableTags}
        placeholder={t('manageRecipe.tagsPlaceholder')}
      />

      {/* Notes */}
      <View style={styles.field}>
        <SectionHeader variant="overline" {...notesField.labelProps}>
          {t('manageRecipe.notes')}
        </SectionHeader>
        <ThemedTextInput
          style={styles.notesInput}
          placeholder={t('labels.addAnyNotesAboutThisRecipe')}
          value={notes}
          onChangeText={setNotes}
          onBlur={handleNotesBlur}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
          maxLength={MAX_SAVED_RECIPE_NOTE_LENGTH}
          {...notesField.inputProps}
        />
      </View>

      <SettingsSection>
        <SettingPressRow
          title={t('recipes.removeFromSaved')}
          icon="trash-outline"
          destructive
          disabled={updating}
          onPress={handleRemove}
        />
      </SettingsSection>
    </>
  );
};

export const ManageRecipeSheet: React.FC<ManageRecipeSheetProps> = ({
  visible,
  ...content
}) => {
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={content.onClose}
      contentContainerStyle={styles.contentContainer}
      style={styles.scrollView}
    >
      {opening ? <ManageRecipeContent key={opening.id} {...content} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    paddingVertical: theme.spacing.lg,
  },
  updatingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.primaryLight,
    paddingVertical: theme.spacing.sm,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    gap: theme.spacing.sm,
  },
  // A label over its control; the sheet spaces one field from the next.
  field: {
    gap: theme.spacing.sm,
  },
  // Whole targets side by side, the run pulled by their slack at its ends.
  ratingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    margin: -iconTargetSlack(theme, 'lg'),
  },
  ratingText: {
    marginLeft: theme.spacing.sm,
  },
  notesInput: {
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.md,
    ...theme.type.body,
    color: theme.colors.textPrimary,
    backgroundColor: theme.colors.surface,
    minHeight: 80,
  },
}));
