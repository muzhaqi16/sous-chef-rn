import React, { useState } from 'react';
import { View } from 'react-native';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { TagInput } from '#features/recipes/components/TagInput';
import { Text } from '#components/atoms/Text';
import { InlineFolderChooser } from '#features/recipes/components/InlineFolderChooser';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { useOpening } from '#hooks/ui/useOpening';
import { MAX_SAVED_RECIPE_NOTE_LENGTH } from '#features/recipes/domain/savedNoteLimit';
import { reportValidationErrors } from '#utils/validation/common';
import { defaultFolderFirst } from '#features/recipes/utils/folders';
import { tagToAdd } from '#features/recipes/utils/tags';
import { saveRecipeDefaults, saveRecipeSchema } from './saveRecipeFormConfig';

export interface SaveRecipeSheetProps {
  visible: boolean;
  onClose: () => void;
  folders: string[];
  availableTags: string[];
  /** Resolves true once the save stands; a refusal keeps the sheet open. */
  onSave: (options: {
    /** Null files the recipe in no folder. */
    folder: string | null;
    tags?: string[];
    notes?: string;
  }) => Promise<boolean>;
  saving?: boolean;
  recipeName?: string;
}

type SaveRecipeFormProps = Omit<SaveRecipeSheetProps, 'visible'>;

/** One opening: the default folder picked, no tags, no notes. */
const SaveRecipeForm: React.FC<SaveRecipeFormProps> = ({
  onClose,
  folders,
  availableTags,
  onSave,
  saving = false,
  recipeName,
}) => {
  const { t } = useTranslation('recipes');
  const notesField = useLabelledField({ label: t('saveRecipe.notesOptional') });

  const { control, handleSubmit, setValue, formState } = useForm({
    resolver: yupResolver(saveRecipeSchema),
    defaultValues: saveRecipeDefaults,
  });
  useSheetUnsavedInput(formState.isDirty);
  const [folder, tags, tagDraft] = useWatch({
    control,
    name: ['folder', 'tags', 'tagDraft'],
  });
  // Folders made here, shown before the save creates them.
  const [localFolders, setLocalFolders] = useState<string[]>([]);

  const pickFolder = (picked: string | null) =>
    setValue('folder', picked, { shouldDirty: true });

  const save = handleSubmit(async values => {
    // A press on the header leaves the tag field focused, its draft not added.
    const typedTag = tagToAdd(values.tags, values.tagDraft);
    const allTags = typedTag ? [...values.tags, typedTag] : values.tags;

    const saved = await onSave({
      // The folder row's own Create may not have been pressed either.
      folder: values.folderDraft || values.folder,
      tags: allTags.length > 0 ? allTags : undefined,
      notes: values.notes.trim() || undefined,
    });

    if (saved) onClose();
  }, reportValidationErrors);

  const handleCreateFolder = (name: string) => {
    // Held locally so the new folder appears in the list before the save that
    // will actually create it server-side.
    setLocalFolders(prev => (prev.includes(name) ? prev : [...prev, name]));
    pickFolder(name);
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('saveRecipe.title')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void save();
            },
            loading: saving,
          }}
        />
      </SheetHeaderSlot>

      {!!recipeName && (
        <Text role="caption" tone="secondary" align="center" numberOfLines={1}>
          {recipeName}
        </Text>
      )}

      <InlineFolderChooser
        folders={defaultFolderFirst([...folders, ...localFolders])}
        selectedFolder={folder}
        onSelect={pickFolder}
        onCreateFolder={handleCreateFolder}
        onDraftChange={typed =>
          setValue('folderDraft', typed, { shouldDirty: true })
        }
      />

      {/* Tags */}
      <TagInput
        label={t('saveRecipe.tagsOptional')}
        tags={tags}
        onTagsChange={picked => setValue('tags', picked, { shouldDirty: true })}
        draft={tagDraft}
        onDraftChange={typed =>
          setValue('tagDraft', typed, { shouldDirty: true })
        }
        suggestions={availableTags}
        placeholder={t('saveRecipe.tagsPlaceholder')}
      />

      {/* Notes */}
      <View style={styles.field}>
        <SectionHeader variant="overline" {...notesField.labelProps}>
          {t('saveRecipe.notesOptional')}
        </SectionHeader>
        <Controller
          control={control}
          name="notes"
          render={({ field }) => (
            <ThemedTextInput
              ref={field.ref}
              style={styles.notesInput}
              placeholder={t('labels.addAnyNotesAboutThisRecipe')}
              maxLength={MAX_SAVED_RECIPE_NOTE_LENGTH}
              {...notesField.inputProps}
              defaultValue={field.value}
              onChangeText={field.onChange}
              onBlur={field.onBlur}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />
          )}
        />
      </View>
    </>
  );
};

export const SaveRecipeSheet: React.FC<SaveRecipeSheetProps> = ({
  visible,
  ...form
}) => {
  const opening = useOpening(visible);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={form.onClose}
      contentContainerStyle={styles.contentContainer}
      style={styles.scrollView}
    >
      {opening ? <SaveRecipeForm key={opening.id} {...form} /> : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  scrollView: {
    flex: 1,
  },
  contentContainer: {
    paddingVertical: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
  },
  // A label over its control; the sheet spaces one field from the next.
  field: {
    gap: theme.spacing.sm,
  },
  notesInput: {
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    ...theme.type.body,
    color: theme.colors.textPrimary,
    backgroundColor: theme.colors.surface,
    minHeight: 60,
  },
}));
