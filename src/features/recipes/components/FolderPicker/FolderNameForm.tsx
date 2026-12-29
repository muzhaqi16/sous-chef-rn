import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { SectionHeader } from '#components/atoms/SectionHeader';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { reportValidationErrors } from '#utils/validation/common';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

import { MAX_RECIPE_FOLDER_LENGTH } from '#features/recipes/domain/recipeLimits';
import {
  folderNameSchema,
  type FolderNameFormContext,
  type FolderNameFormValues,
} from './folderNameFormConfig';

interface FolderNameFormProps {
  /** The heading above the field, which names it. */
  label: string;
  /** Called with the trimmed name. */
  onSubmit: (name: string) => void;
  /** Its action's label: Create, or Rename. */
  actionLabel: string;
  /** The name it starts from; empty for a new folder. */
  initialName?: string;
  /** Names other folders already have, refused on the field. */
  takenNames?: readonly string[];
  /** While the action runs, its button waits. */
  busy?: boolean;
  /** While another action on the folder runs. */
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** Told the name as it is typed, for an owner whose own save includes it. */
  onDraftChange?: (name: string) => void;
}

/** A folder's name, new or renamed, mounted fresh each time it opens. */
export const FolderNameForm: React.FC<FolderNameFormProps> = ({
  label,
  onSubmit,
  actionLabel,
  initialName = '',
  takenNames = [],
  busy = false,
  disabled = false,
  placeholder,
  autoFocus = false,
  onDraftChange,
}) => {
  const { t } = useTranslation('recipes');
  const {
    control,
    handleSubmit,
    formState: { isDirty, errors },
  } = useForm<FolderNameFormValues, FolderNameFormContext>({
    resolver: yupResolver(folderNameSchema),
    defaultValues: { name: initialName },
    context: { takenNames },
  });
  useSheetUnsavedInput(isDirty);
  const labelled = useLabelledField({ label, error: errors.name?.message });
  const inert = busy || disabled;
  const submit = handleSubmit(({ name }) => {
    onSubmit(name);
  }, reportValidationErrors);

  return (
    <Controller
      control={control}
      name="name"
      render={({ field, fieldState }) => (
        <View style={styles.form}>
          <SectionHeader variant="overline" {...labelled.labelProps}>
            {label}
          </SectionHeader>
          <View style={styles.row}>
            <ThemedTextInput
              ref={field.ref}
              {...labelled.inputProps}
              style={styles.input}
              placeholder={placeholder ?? t('labels.enterFolderName')}
              defaultValue={field.value}
              onChangeText={typed => {
                field.onChange(typed);
                onDraftChange?.(typed);
              }}
              onBlur={field.onBlur}
              autoFocus={autoFocus}
              maxLength={MAX_RECIPE_FOLDER_LENGTH}
              autoCapitalize="words"
              editable={!inert}
              onSubmitEditing={() => {
                void submit();
              }}
            />
            <Button
              title={actionLabel}
              onPress={() => {
                void submit();
              }}
              loading={busy}
              disabled={disabled}
            />
          </View>
          {fieldState.error ? (
            <Text role="error" tone="error">
              {fieldState.error.message}
            </Text>
          ) : null}
        </View>
      )}
    />
  );
};

const styles = StyleSheet.create(theme => ({
  form: {
    gap: theme.spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  input: {
    flex: 1,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.base,
    ...theme.type.body,
    color: theme.colors.textPrimary,
    backgroundColor: theme.colors.surface,
  },
}));
