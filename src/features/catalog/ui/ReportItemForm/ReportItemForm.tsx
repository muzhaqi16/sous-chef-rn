import React, { useState } from 'react';
import {
  useEnclosingSheetCloseGuard,
  useSheetUnsavedInput,
} from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { View } from 'react-native';
import { useTranslation } from '#i18n';
import { StyleSheet } from 'react-native-unistyles';
import { BottomSheetFormScrollView } from '#components/atoms/BottomSheetFormScrollView';
import { ThemedTextInput } from '#components/atoms/themedComponents';
import { AppPressable } from '#components/atoms/AppPressable';
import { Text } from '#components/atoms/Text';
import { Icon } from '#components/atoms/Icon';
import { CachedImage } from '#components/atoms/CachedImage';
import { useLabelledField } from '#hooks/ui/useFieldAccessibility';
import { useReportItem } from '#features/catalog/hooks/useReportItem';
import { MIN_EDIT_REASON_LENGTH } from '#features/catalog/utils/itemValidation';
import { catalogTestIDs } from '#features/catalog/testIDs';

export interface ReportItemTarget {
  id: string;
  name: string;
  imageUrl?: string | null;
  brandName?: string | null;
}

interface ReportItemFormProps {
  /** The items the user can see right now. A single candidate skips the picker. */
  candidates: ReportItemTarget[];
  /** Return to the search step of the host sheet. */
  onClose: () => void;
}

/**
 * The "report" step of the morphing `AddItemSheet`, not a sheet of its own — a
 * second `BottomSheetModal` minimizes the host under gorhom's default
 * `stackBehavior: 'switch'`. Free-text because an autocomplete row shows only
 * name, brand and thumbnail; the barcode flow suggests structured edits.
 */
export const ReportItemForm: React.FC<ReportItemFormProps> = ({
  candidates,
  onClose,
}) => {
  const { t } = useTranslation('catalog');
  const { reportItem, loading } = useReportItem();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const trimmedReason = reason.trim();
  useSheetUnsavedInput(!!trimmedReason);
  const closeGuard = useEnclosingSheetCloseGuard();
  // A header's Back does not ask by itself, and this one drops the reason.
  const goBack = () => {
    if (closeGuard) closeGuard.requestClose(onClose);
    else onClose();
  };
  const { labelProps, inputProps } = useLabelledField({
    label: t('reportItem.reasonLabel'),
  });
  const reasonTooShort = trimmedReason.length < MIN_EDIT_REASON_LENGTH;

  const onlyCandidateId =
    candidates.length === 1 ? candidates[0]?.id ?? null : null;
  const targetId = selectedId ?? onlyCandidateId;
  const target = candidates.find(item => item.id === targetId);

  const handleSubmit = async () => {
    if (!targetId || reasonTooShort) return;
    const succeeded = await reportItem(targetId, reason);
    // On failure the step stays put so the typed reason survives a retry.
    if (succeeded) onClose();
  };

  return (
    <View style={styles.container}>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('reportItem.title')}
          leading="back"
          leadingTestID={catalogTestIDs.reportItemCancelButton}
          onClose={goBack}
          confirm={{
            onPress: () => {
              void handleSubmit();
            },
            accessibilityLabel: t('reportItem.submit'),
            loading,
            disabled: !target || reasonTooShort,
            testID: catalogTestIDs.reportItemSubmitButton,
          }}
        />
      </SheetHeaderSlot>
      <BottomSheetFormScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {!target ? (
          <View>
            <Text role="caption" tone="secondary" style={styles.prompt}>
              {t('reportItem.pickPrompt')}
            </Text>
            {candidates.map(item => (
              <AppPressable
                key={item.id}
                style={styles.candidateRow}
                onPress={() => setSelectedId(item.id)}
              >
                {item.imageUrl ? (
                  <CachedImage
                    uri={item.imageUrl}
                    style={styles.candidateImage}
                    displaySize={40}
                  />
                ) : (
                  <View style={styles.candidatePlaceholder}>
                    <Icon name="cube-outline" size="sm" tone="primary" />
                  </View>
                )}
                <View style={styles.candidateInfo}>
                  <Text role="bodyStrong" numberOfLines={1}>
                    {item.name}
                  </Text>
                  {!!item.brandName && (
                    <Text role="caption" tone="secondary" numberOfLines={1}>
                      {item.brandName}
                    </Text>
                  )}
                </View>
                <Icon
                  name="chevron-forward"
                  size="xsPlus"
                  tone="textSecondary"
                />
              </AppPressable>
            ))}
          </View>
        ) : (
          <View style={styles.stack}>
            <View>
              <Text role="bodyStrong" numberOfLines={1}>
                {target.name}
              </Text>
              {!!target.brandName && (
                <Text role="caption" tone="secondary" numberOfLines={1}>
                  {target.brandName}
                </Text>
              )}
            </View>
            <View style={styles.field}>
              <Text role="label" {...labelProps}>
                {t('reportItem.reasonLabel')}
              </Text>
              <ThemedTextInput
                {...inputProps}
                style={styles.reasonInput}
                value={reason}
                onChangeText={setReason}
                placeholder={t('reportItem.reasonPlaceholder')}
                multiline
                numberOfLines={3}
                editable={!loading}
                testID={catalogTestIDs.reportItemReasonInput}
              />
              {/* Says why submit is disabled. Withheld until they start typing, so
                it reads as guidance rather than an error on an untouched field. */}
              {!!trimmedReason && !!reasonTooShort && (
                <Text role="caption" tone="secondary">
                  {t('reportItem.reasonTooShort', {
                    count: MIN_EDIT_REASON_LENGTH,
                  })}
                </Text>
              )}
            </View>
          </View>
        )}
      </BottomSheetFormScrollView>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: theme.layout.pageGutter,
    paddingBottom: theme.spacing.xl,
  },
  prompt: {
    marginBottom: theme.spacing.md,
  },
  candidateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
    borderBottomWidth: theme.borderWidth.hairline,
    borderBottomColor: theme.colors.border,
  },
  candidateImage: {
    width: 40,
    height: 40,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
  },
  candidatePlaceholder: {
    width: 40,
    height: 40,
    borderRadius: theme.radii.sm,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surfaceVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  candidateInfo: {
    flex: 1,
  },
  stack: {
    gap: theme.layout.stackGap,
  },
  field: {
    gap: theme.spacing.sm,
  },
  reasonInput: {
    minHeight: 96,
    textAlignVertical: 'top',
    ...theme.type.body,
    borderWidth: theme.borderWidth.hairline,
    borderColor: theme.colors.controlBorder,
    borderRadius: theme.radii.md,
    borderCurve: 'continuous',
    padding: theme.spacing.md,
  },
}));
