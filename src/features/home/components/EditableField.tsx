import React, { useState } from 'react';
import { IconButton } from '#components/atoms/IconButton';
import { useTranslation } from '#i18n';
import { View } from 'react-native';
import { OnPrimaryActivityIndicator } from '#components/atoms/themedComponents';
import { AppPressable } from '#components/atoms/AppPressable';
import { StyleSheet } from 'react-native-unistyles';
import { FormInput } from '#components/atoms/FormInput';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { localizedErrorMessage } from '#services/errorService';
import { Text } from '#components/atoms/Text';

interface EditableFieldProps {
  label: string;
  value: string;
  /** The reason the value was refused, shown on the field; null once saved. */
  onSave: (value: string) => Promise<string | null>;
  placeholder?: string;
  validation?: (value: string) => string | null;
  readOnly?: boolean;
}

/**
 * EditableField - A reusable component for inline editing
 * Handles both display and edit modes with save/cancel actions
 */
export const EditableField: React.FC<EditableFieldProps> = ({
  label,
  value,
  onSave,
  placeholder,
  validation,
  readOnly,
}) => {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [editValue, setEditValue] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleStartEdit = () => {
    setEditValue(value);
    setError(null);
    setEditing(true);
  };

  const handleCancel = () => {
    setEditValue(value);
    setError(null);
    setEditing(false);
  };

  const handleSave = () => {
    // Validate if validation function provided
    if (validation) {
      const validationError = validation(editValue);
      if (validationError) {
        setError(validationError);
        return;
      }
    }

    setError(null);

    void executeWithLoadingState(
      async () => {
        const refused = await onSave(editValue);
        if (refused) {
          setError(refused);
          return;
        }
        setEditing(false);
      },
      setSaving,
      err => {
        setError(localizedErrorMessage(err, t('errors.saveFailed')));
      },
    );
  };

  if (editing) {
    return (
      <View style={styles.editing}>
        <FormInput
          label={label}
          value={editValue}
          onChangeText={setEditValue}
          placeholder={placeholder}
          autoFocus
          error={error ?? undefined}
        />
        <View style={styles.editActions}>
          <AppPressable
            style={styles.cancelButton}
            onPress={handleCancel}
            disabled={saving}
          >
            <Text role="bodyStrong" tone="secondary">
              {t('labels.cancel')}
            </Text>
          </AppPressable>
          <AppPressable
            style={styles.saveButton}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <OnPrimaryActivityIndicator size="small" />
            ) : (
              <Text role="bodyStrong" style={styles.saveButtonText}>
                {t('labels.save')}
              </Text>
            )}
          </AppPressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.nameRow}>
      <View style={styles.nameContainer}>
        <Text role="caption" tone="secondary" style={styles.nameLabel}>
          {label}
        </Text>
        <Text role="heading">{value}</Text>
      </View>
      {!readOnly && (
        <IconButton
          name="create-outline"
          size="sm"
          onPress={handleStartEdit}
          accessibilityLabel={t('labels.edit')}
          style={styles.editIconButton}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: theme.spacing.sm,
  },
  nameContainer: {
    flex: 1,
  },
  nameLabel: {
    marginBottom: theme.spacing.xs,
  },
  editIconButton: {
    padding: theme.spacing.sm,
  },
  // The field over its save and cancel.
  editing: {
    gap: theme.layout.stackGap,
  },
  editActions: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    backgroundColor: theme.colors.surface,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.border,
  },
  saveButton: {
    flex: 1,
    paddingVertical: theme.spacing.sm,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    backgroundColor: theme.colors.primary,
  },
  saveButtonText: {
    color: theme.colors.neutral[0],
  },
}));
