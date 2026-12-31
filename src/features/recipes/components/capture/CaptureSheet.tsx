import React, { useState } from 'react';
import { View } from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { FormInput } from '#components/atoms/FormInput';
import { FormTextArea } from '#components/atoms/FormTextArea';
import { Text } from '#components/atoms/Text';
import { Button } from '#components/molecules/Button';
import { reportValidationErrors } from '#utils/validation/common';
import type { CaptureRequest } from '#features/recipes/domain/capture';
import type { CaptureStart } from '#features/recipes/hooks/useRecipeCapture';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { MAX_CAPTURE_TEXT } from '#features/recipes/domain/recipeLimits';
import { CaptureFormFrame, CaptureSheetShell } from './CaptureSheetShell';
import { captureRefusal } from '#features/recipes/utils/recipeCaptureOutcome';
import {
  captureFormDefaults,
  captureFormSchema,
  captureRequestOf,
  type CaptureFormContext,
  type CaptureFormValues,
  type CaptureSheetKind,
} from '#features/recipes/utils/captureFormConfig';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';

/** The error type of a refusal the server made, as against a rule the form holds. */
const REFUSED = 'refused';

const pasteLink = async (onChange: (value: string) => void) => {
  const pasted = (await Clipboard.getString()).trim();
  if (pasted) onChange(pasted);
};

interface CaptureFormProps {
  initialKind: CaptureSheetKind;
  textAllowed: boolean;
  onSend: (request: CaptureRequest) => Promise<CaptureStart>;
  sending: boolean;
  onClose: () => void;
}

const CaptureForm: React.FC<CaptureFormProps> = ({
  initialKind,
  textAllowed,
  onSend,
  sending,
  onClose,
}) => {
  const { t } = useTranslation('recipes');
  const [kind, setKind] = useState(initialKind);
  const [failure, setFailure] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    formState: { isDirty },
  } = useForm<CaptureFormValues, CaptureFormContext>({
    resolver: yupResolver(captureFormSchema),
    defaultValues: captureFormDefaults,
    context: { kind },
  });
  useSheetUnsavedInput(isDirty);
  const text = useWatch({ control, name: 'text' });

  const switchToText = () => {
    setKind('text');
    setValue('sourceUrl', getValues('url').trim());
  };

  const send = handleSubmit(async values => {
    const outcome = await onSend(captureRequestOf(kind, values));
    if (outcome.kind === 'started') {
      onClose();
      return;
    }
    const { field, message } = captureRefusal(outcome, t, { textAllowed });
    if (field === null || field === 'photos') setFailure(message);
    else setError(field, { type: REFUSED, message });
  }, reportValidationErrors);

  return (
    <CaptureFormFrame
      title={
        kind === 'link'
          ? t('recipes.captureLinkTitle')
          : t('recipes.captureTextTitle')
      }
      onClose={onClose}
      failure={failure}
      sending={sending}
      onSend={() => {
        setFailure(null);
        void send();
      }}
    >
      {kind === 'link' ? (
        <Controller
          control={control}
          name="url"
          render={({ field, fieldState }) => (
            <>
              <FormInput
                ref={field.ref}
                label={t('recipes.captureLinkLabel')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                placeholder={t('recipes.captureLinkPlaceholder')}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                error={fieldState.error?.message}
                editable={!sending}
                testID={recipesTestIDs.captureUrlInput}
              />
              <View style={styles.actions}>
                {textAllowed && fieldState.error?.type === REFUSED ? (
                  <Button
                    variant="outline"
                    size="small"
                    onPress={switchToText}
                    testID={recipesTestIDs.captureUseText}
                  >
                    {t('recipes.captureUseTextInstead')}
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="small"
                    icon="clipboard-outline"
                    onPress={() => {
                      void pasteLink(field.onChange);
                    }}
                  >
                    {t('recipes.capturePasteLink')}
                  </Button>
                )}
              </View>
            </>
          )}
        />
      ) : (
        <>
          <Controller
            control={control}
            name="text"
            render={({ field, fieldState }) => (
              <FormTextArea
                ref={field.ref}
                label={t('recipes.captureTextLabel')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                placeholder={t('recipes.captureTextPlaceholder')}
                maxLength={MAX_CAPTURE_TEXT}
                numberOfLines={8}
                error={fieldState.error?.message}
                editable={!sending}
                testID={recipesTestIDs.captureTextInput}
              />
            )}
          />
          <Text role="footnote" tone="tertiary" style={styles.count}>
            {t('recipes.captureTextCount', {
              count: text.length,
              max: MAX_CAPTURE_TEXT,
            })}
          </Text>
          <Controller
            control={control}
            name="sourceUrl"
            render={({ field, fieldState }) => (
              <FormInput
                ref={field.ref}
                label={t('recipes.captureSourceLabel')}
                value={field.value}
                onChangeText={field.onChange}
                onBlur={field.onBlur}
                placeholder={t('recipes.captureLinkPlaceholder')}
                keyboardType="url"
                autoCapitalize="none"
                autoCorrect={false}
                error={fieldState.error?.message}
                editable={!sending}
                testID={recipesTestIDs.captureSourceInput}
              />
            )}
          />
        </>
      )}
    </CaptureFormFrame>
  );
};

interface CaptureSheetProps {
  visible: boolean;
  kind: CaptureSheetKind;
  /** A refused link offers the page's text instead. */
  textAllowed: boolean;
  /**
   * Starts the capture. It comes from the screen: the sheet renders outside
   * the navigator, and the capture's outcome toast navigates.
   */
  onSend: (request: CaptureRequest) => Promise<CaptureStart>;
  sending: boolean;
  onDismiss: () => void;
}

/** A recipe from a page's link, or from text the user pastes. */
export const CaptureSheet: React.FC<CaptureSheetProps> = ({
  visible,
  kind,
  textAllowed,
  onSend,
  sending,
  onDismiss,
}) => (
  <CaptureSheetShell visible={visible} payload={kind} onDismiss={onDismiss}>
    {initialKind =>
      initialKind ? (
        <CaptureForm
          initialKind={initialKind}
          textAllowed={textAllowed}
          onSend={onSend}
          sending={sending}
          onClose={onDismiss}
        />
      ) : null
    }
  </CaptureSheetShell>
);

const styles = StyleSheet.create(() => ({
  actions: {
    flexDirection: 'row',
  },
  count: {
    alignSelf: 'flex-end',
  },
}));
