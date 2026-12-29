import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import { Text } from '#components/atoms/Text';
import { ThemedActivityIndicator } from '#components/atoms/themedComponents';
import { BaseInput } from '#components/molecules/BaseInput/BaseInput';
import { Button } from '#components/molecules/Button';
import {
  codeEntrySchema,
  type CodeEntryFormValues,
} from '#components/organisms/codeEntryFormConfig';
import type { ShareLinkPreview } from '#features/home/domain/shareLink';
import { reportValidationErrors } from '#utils/validation/common';

/** A code this long can name a home, so leaving the field looks it up. */
const PREVIEW_MIN_LENGTH = 4;

interface JoinHomeFormProps {
  /** Receives the code as issued, in capitals; a blank one never reaches it. */
  onSubmit: (code: string) => Promise<void>;
  onPreview: (code: string) => void;
  onCancel: () => void;
  isJoining: boolean;
  loadingPreview: boolean;
  preview: ShareLinkPreview | null;
}

export const JoinHomeForm: React.FC<JoinHomeFormProps> = ({
  onSubmit,
  onPreview,
  onCancel,
  isJoining,
  loadingPreview,
  preview,
}) => {
  const { t } = useTranslation('home');
  const { control, handleSubmit } = useForm<CodeEntryFormValues>({
    resolver: yupResolver(
      codeEntrySchema(() => t('labels.pleaseEnterAJoinCode')),
    ),
    defaultValues: { code: '' },
  });

  return (
    <View style={styles.joinForm}>
      <Controller
        control={control}
        name="code"
        render={({ field, fieldState }) => (
          <BaseInput
            ref={field.ref}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={() => {
              field.onBlur();
              const code = field.value.trim().toUpperCase();
              if (code.length >= PREVIEW_MIN_LENGTH) onPreview(code);
            }}
            placeholder={t('labels.enterJoinCode')}
            autoCapitalize="characters"
            errorMessage={fieldState.error?.message}
          />
        )}
      />
      {!!loadingPreview && <ThemedActivityIndicator size="small" />}
      {!!preview && (
        <View style={styles.previewCard}>
          <Text role="heading" style={styles.previewTitle}>
            {preview.name}
          </Text>
          <Text role="caption" style={styles.previewSubtitle}>
            {preview.isAlreadyMember
              ? t('joinHome.alreadyInThisHome')
              : t('labels.memberCount', { count: preview.memberCount ?? 0 })}
          </Text>
        </View>
      )}
      <View style={styles.formActions}>
        <Button variant="secondary" onPress={onCancel} fullWidth>
          {t('labels.cancel')}
        </Button>
        <Button
          loading={isJoining}
          onPress={handleSubmit(
            ({ code }) => onSubmit(code),
            reportValidationErrors,
          )}
          variant="primary"
          style={styles.button}
        >
          {t('homeManagement.join')}
        </Button>
      </View>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  joinForm: {
    backgroundColor: theme.colors.surface,
    gap: theme.layout.stackGap,
  },
  formActions: {
    flexDirection: 'row',
    gap: theme.spacing.md,
  },
  button: {
    flex: 1,
  },
  previewCard: {
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceVariant,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    gap: theme.spacing.xs,
  },
  previewTitle: {
    color: theme.colors.textPrimary,
  },
  previewSubtitle: {
    color: theme.colors.textSecondary,
  },
}));
