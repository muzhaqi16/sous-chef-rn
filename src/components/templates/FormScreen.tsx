import React from 'react';
import { View } from 'react-native';
import { usePreventRemove } from '@react-navigation/native';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import type { UnsavedChanges } from '#hooks/navigation/useFormScreenExit';
import { useUnsavedInput } from '#hooks/ui/useUnsavedInput';
import { Screen } from './Screen';

interface FormScreenProps {
  title: string;
  onClose: () => void;
  onSave: () => void;
  loading?: boolean;
  /** False while there is nothing to save — the form is still loading, or gone. */
  canSave?: boolean;
  /** `Screen`'s: false when the first child brings its own, as a tab strip does. */
  leadIn?: boolean;
  /**
   * While it holds input not yet saved, leaving by any route (close, back, a
   * gesture) asks first (`useFormScreenExit`).
   */
  unsavedChanges: UnsavedChanges;
  children: React.ReactNode;
  testID?: string;
  submitButtonTestID?: string;
}

/**
 * A full-screen form with close and confirm in the header. A `Screen` preset,
 * not a sheet: it fills the screen and pushes like one, so the sheet shell's
 * rules — a snap point, a backdrop claim, a drag handle — do not apply.
 */
export const FormScreen: React.FC<FormScreenProps> = ({
  title,
  onClose,
  onSave,
  loading = false,
  canSave = true,
  leadIn = true,
  unsavedChanges,
  children,
  testID,
  submitButtonTestID,
}) => {
  const { t } = useTranslation('common');
  const { navigation } = useAppNavigation();
  useUnsavedInput(unsavedChanges.hasInput);
  usePreventRemove(unsavedChanges.hasInput, ({ data }) => {
    unsavedChanges.confirm(() => navigation.dispatch(data.action));
  });
  return (
    <Screen
      testID={testID}
      leadIn={leadIn}
      header={{
        title,
        actions: [
          {
            icon: 'checkmark',
            accessibilityLabel: t('labels.save'),
            onPress: onSave,
            variant: 'primary',
            loading,
            disabled: loading || !canSave,
            testID: submitButtonTestID,
          },
        ],
        close: onClose,
      }}
    >
      <View style={styles.body}>{children}</View>
    </Screen>
  );
};

const styles = StyleSheet.create(theme => ({
  // Grows so a centred loading or error state still fills the screen; its
  // fields are a stack, spaced here rather than by each field.
  body: {
    flexGrow: 1,
    gap: theme.layout.stackGap,
  },
}));
