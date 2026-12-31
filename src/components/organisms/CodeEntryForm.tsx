import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { Icon, type IconName } from '#components/atoms/Icon';
import { Text } from '#components/atoms/Text';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { Button } from '#components/molecules/Button';
import { reportValidationErrors } from '#utils/validation/common';
import {
  codeEntrySchema,
  type CodeEntryFormValues,
} from '#utils/validation/codeEntry';

interface CodeEntryFormProps {
  icon: IconName;
  title: string;
  description: string;
  defaultCode?: string;
  placeholder: string;
  submitLabel: string;
  /** Shown on the field when it is submitted blank. */
  requiredMessage: () => string;
  /** Receives the code as issued, in capitals; a blank one never reaches it. */
  onSubmit: (code: string) => void;
  submitting?: boolean;
}

/**
 * A share or join code typed in full width, and the one action it starts. It
 * starts at the top of its page, so the keyboard leaves the action in view.
 */
export const CodeEntryForm: React.FC<CodeEntryFormProps> = ({
  icon,
  title,
  description,
  defaultCode = '',
  placeholder,
  submitLabel,
  requiredMessage,
  onSubmit,
  submitting = false,
}) => {
  const { control, handleSubmit } = useForm<CodeEntryFormValues>({
    resolver: yupResolver(codeEntrySchema(requiredMessage)),
    defaultValues: { code: defaultCode },
  });
  const submit = handleSubmit(({ code }) => {
    onSubmit(code);
  }, reportValidationErrors);

  return (
    <View style={styles.form}>
      <View style={styles.intro}>
        <Icon name={icon} size="xl" tone="primary" />
        <Text role="heading" accessibilityRole="header" align="center">
          {title}
        </Text>
        <Text role="body" tone="secondary" align="center">
          {description}
        </Text>
      </View>
      <Controller
        control={control}
        name="code"
        render={({ field, fieldState }) => (
          <BaseInput
            ref={field.ref}
            style={styles.inputText}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={placeholder}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!submitting}
            errorMessage={fieldState.error?.message}
          />
        )}
      />
      <Button
        title={submitLabel}
        onPress={() => {
          void submit();
        }}
        loading={submitting}
      />
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  form: {
    gap: theme.layout.stackGap,
  },
  intro: {
    alignItems: 'center',
    gap: theme.spacing.sm,
  },
  inputText: {
    textAlign: 'center',
    ...theme.type.heading,
  },
}));
