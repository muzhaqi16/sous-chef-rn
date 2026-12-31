import React, { useState } from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import { Controller, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { useTranslation } from '#i18n';
import type { Report } from '#features/profile/domain/report';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { Label } from '#components/atoms/Label';
import { Text } from '#components/atoms/Text';
import { AlertBanner } from '#components/molecules/AlertBanner';
import { RadioRow } from '#components/molecules/RadioRow';
import { toastService } from '#services/toastService';
import { firstNonBlank } from '#domain/firstNonBlank';
import { reportValidationErrors } from '#utils/validation/common';
import { useReportContent } from '#features/profile/hooks/useReportContent';
import { REPORT_TYPE_LABEL_KEYS } from '#features/profile/utils/reportLabels';
import { profileTestIDs } from '#features/profile/testIDs';
import { REPORT_REASONS } from '#features/profile/domain/report';
import {
  reportContentDefaults,
  reportContentSchema,
  type ReportContentFormValues,
} from '#features/profile/utils/reportContentFormConfig';
import { useOpening } from '#hooks/ui/useOpening';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

/** Who is reported and, with both content fields, which of their content. */
export type ReportTarget = Pick<
  Report,
  'reportedUserId' | 'contentType' | 'contentId'
>;

interface ReportContentFormProps {
  target: ReportTarget;
  onClose: () => void;
}

const ReportContentForm: React.FC<ReportContentFormProps> = ({
  target,
  onClose,
}) => {
  const { t } = useTranslation('profile');
  const { reportContent } = useReportContent();
  const [sending, setSending] = useState(false);
  // The submission's failure; a field's own message stays on the field.
  const [failure, setFailure] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    formState: { isDirty },
  } = useForm<ReportContentFormValues>({
    resolver: yupResolver(reportContentSchema),
    defaultValues: reportContentDefaults,
  });
  useSheetUnsavedInput(isDirty);

  const send = handleSubmit(async ({ type, description }) => {
    if (!type) return;
    setFailure(null);
    setSending(true);
    const outcome = await reportContent({
      ...target,
      type,
      description: firstNonBlank(description),
    });
    setSending(false);

    switch (outcome.status) {
      case 'failed':
        // The sheet stays open with what was written.
        setFailure(outcome.body);
        return;
      case 'alreadyOpen':
        toastService.info(t('reports.alreadyOpen'));
        break;
      case 'sent':
        toastService.success(t('reports.sent'));
        break;
    }
    onClose();
  }, reportValidationErrors);

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('reports.sheetTitle')}
          onClose={onClose}
          confirm={{
            onPress: () => {
              void send();
            },
            accessibilityLabel: t('reports.send'),
            loading: sending,
            testID: profileTestIDs.reportSendButton,
          }}
        />
      </SheetHeaderSlot>

      <Controller
        control={control}
        name="type"
        // The description rule reads the reason, so a new reason re-runs it.
        rules={{ deps: ['description'] }}
        render={({ field, fieldState }) => (
          <View accessibilityRole="radiogroup" style={styles.field}>
            <Label required>{t('labels.reason')}</Label>
            <View>
              {REPORT_REASONS.map(reason => (
                <RadioRow
                  key={reason}
                  selected={field.value === reason}
                  disabled={sending}
                  onPress={() => field.onChange(reason)}
                  style={styles.reason}
                  testID={profileTestIDs.reportReason(reason)}
                >
                  <Text role="body" style={styles.reasonLabel}>
                    {t(REPORT_TYPE_LABEL_KEYS[reason])}
                  </Text>
                </RadioRow>
              ))}
              {fieldState.error ? (
                <Text role="error" tone="error">
                  {fieldState.error.message}
                </Text>
              ) : null}
            </View>
          </View>
        )}
      />

      <Controller
        control={control}
        name="description"
        render={({ field, fieldState }) => (
          <FormTextArea
            ref={field.ref}
            label={t('reports.descriptionLabel')}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            placeholder={t('reports.descriptionPlaceholder')}
            error={fieldState.error?.message}
            editable={!sending}
            testID={profileTestIDs.reportDescriptionInput}
          />
        )}
      />

      {!!failure && (
        <AlertBanner
          title={failure}
          icon="alert-circle-outline"
          iconLibrary="Ionicons"
          testID={profileTestIDs.reportFailure}
        />
      )}
    </>
  );
};

interface ReportContentSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** Read when the sheet opens; the caller may clear it as the sheet closes. */
  target: ReportTarget | null;
}

/** Reports another user's recipe, review or profile to the moderators. */
export const ReportContentSheet: React.FC<ReportContentSheetProps> = ({
  visible,
  onDismiss,
  target,
}) => {
  const opening = useOpening(visible && target !== null, target);

  return (
    <Sheet
      mode="form"
      headerFromContent
      visible={visible}
      onDismiss={onDismiss}
      contentContainerStyle={styles.content}
    >
      {opening?.payload ? (
        <ReportContentForm
          key={opening.id}
          target={opening.payload}
          onClose={onDismiss}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    paddingBottom: theme.spacing.md,
  },
  // The label over its choices, as a kit field spaces its own.
  field: {
    gap: theme.spacing.sm,
  },
  reason: {
    gap: theme.spacing.base,
    paddingVertical: theme.spacing.smPlus,
  },
  reasonLabel: {
    flex: 1,
  },
}));
