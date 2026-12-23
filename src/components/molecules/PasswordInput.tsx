import React, { useState } from 'react';
import { IconButton } from '#components/atoms/IconButton';

import { StyleSheet } from 'react-native-unistyles';
import type { TextInputProps } from 'react-native';
import type { BaseInputProps } from '#components/molecules/BaseInput/BaseInput';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { useTranslation, type TranslationKey } from '#i18n';
import { NEW_PASSWORD_RULES } from '#utils/validation/common';

/** Which password a field takes, so autofill offers the saved one or a new one. */
type PasswordPurpose = 'current' | 'new';

const AUTOFILL: Record<
  PasswordPurpose,
  Pick<TextInputProps, 'autoComplete' | 'textContentType' | 'passwordRules'>
> = {
  current: { autoComplete: 'current-password', textContentType: 'password' },
  new: {
    autoComplete: 'new-password',
    textContentType: 'newPassword',
    passwordRules: NEW_PASSWORD_RULES,
  },
};

/** A caller's own `placeholder` replaces it. */
const PLACEHOLDER: Record<PasswordPurpose, TranslationKey<'common'>> = {
  current: 'auth.passwordPlaceholder',
  new: 'auth.createPasswordPlaceholder',
};

export interface PasswordInputProps
  extends Omit<
    BaseInputProps,
    'secureTextEntry' | 'autoComplete' | 'textContentType' | 'passwordRules'
  > {
  purpose: PasswordPurpose;
  /** set to false to hide the "show password" toggle */
  showToggle?: boolean;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  purpose,
  showToggle = true,
  ...props
}) => {
  const { t } = useTranslation('common');
  const [visible, setVisible] = useState(false);
  // if showToggle is false, always hide the password
  if (!showToggle) {
    return (
      <BaseInput
        secureTextEntry={true}
        autoCapitalize="none"
        {...AUTOFILL[purpose]}
        placeholder={t(PLACEHOLDER[purpose])}
        {...props}
      />
    );
  }
  return (
    <BaseInput
      secureTextEntry={!visible}
      autoCorrect={false}
      autoCapitalize="none"
      {...AUTOFILL[purpose]}
      placeholder={t(PLACEHOLDER[purpose])}
      rightIcon={
        <IconButton
          name={visible ? 'eye-outline' : 'eye-off-outline'}
          size="sm"
          tone={visible ? 'textPrimary' : 'textTertiary'}
          onPress={() => setVisible(v => !v)}
          accessibilityLabel={
            visible ? t('a11y.hidePassword') : t('a11y.showPassword')
          }
          style={pressedStyles.toggle}
        />
      }
      {...props}
    />
  );
};

const pressedStyles = StyleSheet.create({
  toggle: {
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
