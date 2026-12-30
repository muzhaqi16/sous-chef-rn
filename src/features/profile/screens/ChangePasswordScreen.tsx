import React, { useState } from 'react';
import { View } from 'react-native';
import { Text } from '#components/atoms/Text';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Icon } from '#components/atoms/Icon';
import { localizedErrorMessage } from '#services/errorService';
import { PasswordInput } from '#components/molecules/PasswordInput';
import {
  useChangePassword,
  type ChangePasswordOutcome,
} from '#features/profile/hooks/useChangePassword';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { useFormScreenExit } from '#hooks/navigation/useFormScreenExit';
import { changePasswordSchema } from '#utils/validation/auth';
import { reportValidationErrors } from '#utils/validation/common';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { FormScreen } from '#components/templates/FormScreen';
import { toastService } from '#services/toastService';

interface ChangePasswordForm {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

/** The refused field as a form field, when the server named one of ours. */
const asFormField = (
  field: string | null | undefined,
): keyof ChangePasswordForm | undefined => {
  const name = field?.split('.').pop();
  if (
    name === 'currentPassword' ||
    name === 'newPassword' ||
    name === 'confirmPassword'
  ) {
    return name;
  }
  return undefined;
};

/**
 * A failure that names one of our fields is reported ON it: a toast covers the
 * form, and a dismissed toast cannot say which input it meant.
 */
function reportChangePassword(
  outcome: ChangePasswordOutcome,
  leave: () => void,
  successMessage: { signedIn: string; signedOut: string; biometricOff: string },
  setFieldError: (field: keyof ChangePasswordForm, message: string) => void,
): void {
  if (outcome.status === 'completed') {
    if (outcome.storedSignInDropped) {
      toastService.warning(successMessage.biometricOff);
    } else {
      toastService.success(
        outcome.staysSignedIn
          ? successMessage.signedIn
          : successMessage.signedOut,
      );
    }
    leave();
    return;
  }

  const field = asFormField(outcome.field);
  if (field) {
    setFieldError(field, outcome.body);
    return;
  }
  toastService.error(outcome.body);
}

export const ChangePasswordScreen: React.FC = () => {
  const { t } = useTranslation('profile');
  const { goBack } = useAppNavigation();

  const [isSubmitting, setIsSubmitting] = useState(false);

  const { changePassword } = useChangePassword();

  const form = useForm<ChangePasswordForm>({
    resolver: yupResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });
  const { unsavedChanges, leave } = useFormScreenExit(form.formState.isDirty);

  const onSubmit = (data: ChangePasswordForm) => {
    void executeWithLoadingState(
      async () =>
        reportChangePassword(
          await changePassword({
            currentPassword: data.currentPassword,
            newPassword: data.newPassword,
          }),
          leave,
          {
            signedIn: t('changePassword.successOtherDevicesSignedOut'),
            signedOut: t('changePassword.success'),
            biometricOff: t('changePassword.successBiometricOff'),
          },
          (field, message) => form.setError(field, { message }),
        ),
      setIsSubmitting,
      (error: unknown) => {
        const errorMessage = localizedErrorMessage(
          error,
          t('changePassword.failedFallback'),
        );
        toastService.error(errorMessage);
      },
    );
  };

  return (
    <FormScreen
      title={t('labels.changePassword')}
      onClose={goBack}
      onSave={form.handleSubmit(onSubmit, reportValidationErrors)}
      loading={isSubmitting}
      unsavedChanges={unsavedChanges}
    >
      <View style={styles.contentContainer}>
        <View style={styles.iconContainer}>
          <Icon name="lock-closed-outline" size="2xl" tone="primary" />
        </View>

        <Text role="body" style={styles.subtitle}>
          {t('changePassword.subtitle')}
        </Text>

        <View style={styles.form}>
          <View>
            <Text role="bodyStrong" style={styles.label}>
              {t('changePassword.currentPassword')}
            </Text>
            <Controller
              control={form.control}
              name="currentPassword"
              // The must-differ rule reports on the new password.
              rules={{ deps: ['newPassword'] }}
              render={({ field, fieldState }) => (
                <PasswordInput
                  ref={field.ref}
                  purpose="current"
                  accessibilityLabel={t('changePassword.currentPassword')}
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={t('changePassword.currentPasswordPlaceholder')}
                  errorMessage={fieldState.error?.message}
                  editable={!isSubmitting}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => form.setFocus('newPassword')}
                />
              )}
            />
          </View>

          <View>
            <Text role="bodyStrong" style={styles.label}>
              {t('auth.newPassword')}
            </Text>
            <Controller
              control={form.control}
              name="newPassword"
              // The match rule reports on the confirmation.
              rules={{ deps: ['confirmPassword'] }}
              render={({ field, fieldState }) => (
                <PasswordInput
                  ref={field.ref}
                  purpose="new"
                  accessibilityLabel={t('auth.newPassword')}
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={t('auth.newPasswordPlaceholder')}
                  errorMessage={fieldState.error?.message}
                  editable={!isSubmitting}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => form.setFocus('confirmPassword')}
                />
              )}
            />
          </View>

          <View>
            <Text role="bodyStrong" style={styles.label}>
              {t('changePassword.confirmPassword')}
            </Text>
            <Controller
              control={form.control}
              name="confirmPassword"
              render={({ field, fieldState }) => (
                <PasswordInput
                  ref={field.ref}
                  purpose="new"
                  accessibilityLabel={t('changePassword.confirmPassword')}
                  value={field.value}
                  onChangeText={field.onChange}
                  onBlur={field.onBlur}
                  placeholder={t('auth.confirmPasswordPlaceholder')}
                  errorMessage={fieldState.error?.message}
                  editable={!isSubmitting}
                  returnKeyType="done"
                />
              )}
            />
          </View>
        </View>
      </View>
    </FormScreen>
  );
};

const styles = StyleSheet.create(theme => ({
  contentContainer: {
    alignItems: 'center',
  },
  iconContainer: {
    marginBottom: theme.spacing.xl,
  },
  subtitle: {
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginBottom: theme.spacing.xl,
  },
  form: {
    width: '100%',
    gap: theme.layout.stackGap,
  },
  label: {
    marginBottom: theme.spacing.sm,
  },
}));

export default ChangePasswordScreen;
