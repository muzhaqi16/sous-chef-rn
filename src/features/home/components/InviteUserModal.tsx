import React, { useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import { StyleSheet } from 'react-native-unistyles';
import {
  ThemedTextInput,
  OnPrimaryActivityIndicator as ThemedActivityIndicator,
} from '#components/atoms/themedComponents';
import { Dialog, DialogBody, DialogFooter } from '#components/templates/Dialog';
import type { MembershipRole } from '#entities/home/domain/home';
import { Icon } from '#components/atoms/Icon';
import { useIsApiUnavailable } from '#store/useAppStore';
import { executeWithLoadingState } from '#utils/finallyHelpers';
import { localizedErrorMessage } from '#services/errorService';
import type { Translate } from '#i18n/types';
import { useForm, Controller } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { reportValidationErrors } from '#utils/validation/common';
import {
  inviteUserSchema,
  type InviteUserFormValues,
} from './inviteUserFormConfig';

interface InviteUserModalProps {
  visible: boolean;
  onClose: () => void;
  /** Resolves to the localized reason a refused invite was not sent, if any. */
  onSubmit: (
    email: string,
    role: MembershipRole,
  ) => Promise<string | null | void> | void;
  title?: string;
  submitText?: string;
  cancelText?: string;
  allowedRoles?: MembershipRole[];
}

interface RoleChoice {
  value: MembershipRole;
  label: string;
  description: string;
  icon: string;
  warning?: boolean;
}

function buildRoleOptions(t: Translate): RoleChoice[] {
  return [
    {
      value: 'MEMBER',
      label: t('labels.member'),
      description: t('inviteUser.roleMemberDescription'),
      icon: 'person',
    },
    {
      value: 'ADMIN',
      label: t('labels.admin'),
      description: t('inviteUser.roleAdminDescription'),
      icon: 'settings-outline',
    },
    {
      value: 'GUEST',
      label: t('labels.guest'),
      description: t('inviteUser.roleGuestDescription'),
      icon: 'eye-outline',
    },
    {
      value: 'OWNER',
      label: t('labels.owner'),
      description: t('inviteUser.roleOwnerDescription'),
      icon: 'key',
      warning: true,
    },
  ];
}

interface RoleOptionProps {
  role: RoleChoice;
  selected: boolean;
  onPress: () => void;
  disabled: boolean;
  warningText: string;
}

const RoleOption: React.FC<RoleOptionProps> = ({
  role,
  selected,
  onPress,
  disabled,
  warningText,
}) => {
  const variantStyles = styles.useVariants({ selected });
  return (
    <AppPressable
      style={variantStyles.roleOption}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
    >
      <View style={variantStyles.roleOptionContent}>
        <View style={variantStyles.roleMain}>
          <View style={variantStyles.roleHeaderLeft}>
            <Icon
              name={role.icon}
              size="md"
              tone={selected ? 'primary' : 'textSecondary'}
            />
            <Text role="bodyStrong" style={variantStyles.roleOptionLabel}>
              {role.label}
            </Text>
          </View>
          <Text role="caption" style={variantStyles.roleDescription}>
            {role.description}
          </Text>
          {!!role.warning && selected ? (
            <Text role="bodyStrong" style={variantStyles.warningText}>
              {warningText}
            </Text>
          ) : null}
        </View>
        <View style={variantStyles.radioContainer}>
          <View style={variantStyles.radioOuter}>
            {selected ? <View style={variantStyles.radioInner} /> : null}
          </View>
        </View>
      </View>
    </AppPressable>
  );
};

export const InviteUserModal: React.FC<InviteUserModalProps> = ({
  visible,
  onClose,
  ...formProps
}) => (
  <Dialog visible={visible} onRequestClose={onClose}>
    <InviteUserForm onClose={onClose} {...formProps} />
  </Dialog>
);

const InviteUserForm: React.FC<Omit<InviteUserModalProps, 'visible'>> = ({
  onClose,
  onSubmit,
  title,
  submitText,
  cancelText,
  allowedRoles,
}) => {
  const { t } = useTranslation();
  const resolvedTitle = title ?? t('labels.inviteMemberToHome');
  const resolvedSubmitText = submitText ?? t('inviteUser.submit');
  const resolvedCancelText = cancelText ?? t('labels.cancel');
  const roleOptions = buildRoleOptions(t);
  // Filter role options based on allowed roles
  // If no allowedRoles provided, exclude Owner by default (it's reserved for home creators)
  const availableRoleOptions = roleOptions.filter(roleOption => {
    if (allowedRoles) {
      return allowedRoles.includes(roleOption.value);
    }
    // By default, exclude Owner role
    return roleOption.value !== 'OWNER';
  });

  // Use first available role as default
  const defaultRole = availableRoleOptions[0]?.value ?? 'MEMBER';

  // `error` is the SUBMISSION failure (a server refusal, an offline attempt) —
  // the field's own message lives on the field, where it can be corrected.
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    control,
    handleSubmit: submitForm,
    formState: { errors },
  } = useForm<InviteUserFormValues>({
    resolver: yupResolver(inviteUserSchema),
    defaultValues: { email: '', role: defaultRole },
  });

  const isOffline = useIsApiUnavailable();

  const variantStyles2 = styles.useVariants({ hasError: !!error });

  // Reaching here means the schema passed, so only the submission can fail.
  const onValid = (values: InviteUserFormValues) => {
    if (isOffline) {
      setError(t('inviteUser.offlineError'));
      return;
    }

    setError('');

    void executeWithLoadingState(
      async () => {
        // A refusal stays on screen, inline, with the modal open.
        const refusal = await onSubmit(values.email.trim(), values.role);
        if (refusal) {
          setError(refusal);
          return;
        }
        onClose();
      },
      setIsSubmitting,
      (err: unknown) => {
        // Extract the actual error message from the API (localizedErrorMessage reads
        // Error.message / string and falls back to the localized default).
        setError(localizedErrorMessage(err, t('inviteUser.sendFailed')));
      },
    );
  };

  const handleSubmit = submitForm(onValid, reportValidationErrors);

  return (
    <>
      <DialogBody>
        <Text role="bodyStrong" style={variantStyles2.title}>
          {resolvedTitle}
        </Text>

        {/* Email Input */}
        <View>
          <Text role="bodyStrong" style={variantStyles2.label}>
            {t('inviteUser.emailLabel')}
          </Text>
          <Controller
            control={control}
            name="email"
            render={({ field: { value, onChange, onBlur, ref } }) => (
              <ThemedTextInput
                ref={ref}
                style={variantStyles2.input}
                placeholder={t('inviteUser.emailPlaceholder')}
                value={value}
                onChangeText={text => {
                  onChange(text);
                  if (error) setError('');
                }}
                onBlur={onBlur}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSubmitting}
              />
            )}
          />
          {/* On the field, not in the submission banner: this is the one the
              user can correct without dismissing anything. */}
          {errors.email ? (
            <Text role="error" tone="error" style={variantStyles2.errorText}>
              {errors.email.message}
            </Text>
          ) : null}
        </View>

        {/* Role Selection */}
        <View>
          <Text role="bodyStrong" style={variantStyles2.label}>
            {t('labels.selectRole')}
          </Text>
          <View style={variantStyles2.roleOptions}>
            {availableRoleOptions.map(role => (
              <Controller
                key={role.value}
                control={control}
                name="role"
                render={({ field: { value, onChange } }) => (
                  <RoleOption
                    role={role}
                    selected={value === role.value}
                    onPress={() => onChange(role.value)}
                    disabled={isSubmitting}
                    warningText={t('inviteUser.ownerWarning')}
                  />
                )}
              />
            ))}
          </View>
        </View>

        {/* Error Message */}
        {error ? (
          <Text role="error" tone="error">
            {error}
          </Text>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <View style={variantStyles2.buttonContainer}>
          <AppPressable
            style={variantStyles2.cancelButton}
            onPress={onClose}
            disabled={isSubmitting}
          >
            <Text role="bodyStrong" style={variantStyles2.cancelButtonText}>
              {resolvedCancelText}
            </Text>
          </AppPressable>

          <AppPressable
            style={[
              variantStyles2.submitButton,
              isSubmitting && variantStyles2.disabledButton,
            ]}
            onPress={() => handleSubmit()}
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <ThemedActivityIndicator size="small" />
            ) : (
              <Text role="bodyStrong" style={variantStyles2.submitButtonText}>
                {resolvedSubmitText}
              </Text>
            )}
          </AppPressable>
        </View>
      </DialogFooter>
    </>
  );
};

const styles = StyleSheet.create(theme => ({
  title: {
    textAlign: 'center',
    color: theme.colors.textPrimary,
  },
  label: {
    color: theme.colors.textPrimary,
    marginBottom: theme.spacing.sm,
  },
  roleOptions: {
    gap: theme.spacing.base,
  },
  input: {
    borderWidth: theme.borderWidth.hairline,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    padding: theme.spacing.base,
    ...theme.type.body,
    color: theme.colors.textPrimary,
    backgroundColor: theme.colors.inputBackground,
    variants: {
      hasError: {
        true: { borderColor: theme.colors.error },
        false: { borderColor: theme.colors.border },
      },
    },
  },
  roleOption: {
    borderWidth: theme.borderWidth.medium,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    padding: theme.spacing.base,
    variants: {
      selected: {
        true: {
          borderColor: theme.colors.primary,
          backgroundColor: theme.colors.primaryLight,
        },
        false: {
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.inputBackground,
        },
      },
    },
  },
  roleOptionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.sm,
  },
  roleMain: {
    flex: 1,
  },
  radioContainer: {},
  radioOuter: {
    width: theme.sizes.icon.md,
    height: theme.sizes.icon.md,
    borderRadius: theme.radii.full,
    borderWidth: theme.borderWidth.medium,
    alignItems: 'center',
    justifyContent: 'center',
    variants: {
      selected: {
        true: { borderColor: theme.colors.primary },
        false: { borderColor: theme.colors.border },
      },
    },
  },
  radioInner: {
    width: theme.sizes.icon.sm,
    height: theme.sizes.icon.sm,
    borderRadius: theme.radii.full,
    backgroundColor: theme.colors.primary,
  },
  roleHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginBottom: theme.spacing.xs,
  },
  roleOptionLabel: {
    color: theme.colors.textPrimary,
  },
  roleDescription: {
    color: theme.colors.textSecondary,
  },
  warningText: {
    marginTop: theme.spacing.xsPlus,
    color: theme.colors.warning,
  },
  errorText: {
    marginTop: theme.spacing.xs,
  },
  buttonContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  cancelButton: {
    flex: 1,
    padding: theme.spacing.basePlus,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.sizes.input.md,
    backgroundColor: theme.colors.surfaceVariant,
    marginRight: theme.spacing.sm,
  },
  submitButton: {
    flex: 1,
    padding: theme.spacing.basePlus,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.sizes.input.md,
    marginLeft: theme.spacing.sm,
    backgroundColor: theme.colors.primary,
  },
  disabledButton: {
    opacity: theme.opacity.disabled,
  },
  cancelButtonText: {
    color: theme.colors.textPrimary,
  },
  submitButtonText: {
    color: theme.colors.onPrimary,
  },
}));
