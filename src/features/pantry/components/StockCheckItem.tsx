import React, { useRef } from 'react';
import { View, type ViewInstance } from 'react-native';
import type { FieldErrors } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { AppPressable } from '#components/atoms/AppPressable';
import { Card } from '#components/atoms/Card';
import { ExpandChevron } from '#components/atoms/ExpandChevron';
import { Reveal } from '#components/atoms/Reveal';
import { RowThumbnail } from '#components/atoms/RowThumbnail';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { Chip } from '#components/molecules/Chip';
import { useScrollToView } from '#context/ScrollToViewContext';
import { daysUntilExpiry, frozenDuration, spanOf } from '#domain/expiry';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { useToday } from '#hooks/app/useToday';
import { commonStyles } from '#styles/commonStyles';
import {
  chosenFirst,
  firstAnswers,
  frozenNotesOf,
  refinementOf,
  type GivenAnswer,
} from '../domain/stockCheck';
import { usePantryPermissions } from '../hooks/usePantryPermissions';
import type { StockCheckRow } from '../hooks/useStockCheck';
import { pantryTestIDs } from '../testIDs';
import type { StockCheckRowValues } from '../utils/stockCheckFormConfig';
import {
  amountText,
  FIRST_ANSWER_LABELS,
  FROZEN_NOTE_LABELS,
  REFINEMENT_LABELS,
  threwOutText,
} from '../utils/stockCheckText';
import type { StockCountValues } from '../utils/stockCountFormConfig';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
} from '../utils/wasteReasons';
import { CollapsibleChipPicker } from './CollapsibleChipPicker';
import { StockCountFields } from './StockCountFields';

interface StockCheckItemProps {
  row: StockCheckRow;
  /** Why it is asked about, where the other rows don't share it. */
  evidence: readonly string[];
  values: StockCheckRowValues | undefined;
  /** The one being answered: marked, and its detail open. */
  isOpen: boolean;
  onToggle: () => void;
  onAnswer: (answer: GivenAnswer) => void;
  onCount: (changed: Partial<StockCountValues>) => void;
  onReason: (reason: WasteReason) => void;
  error: string | undefined;
  countErrors: FieldErrors<StockCountValues> | undefined;
}

/**
 * One stack of a check. Its first answers always show; what an answer asks next
 * is open on the row being answered, and folds into what it says on the others.
 */
export const StockCheckItem: React.FC<StockCheckItemProps> = ({
  row,
  evidence,
  values,
  isOpen,
  onToggle,
  onAnswer,
  onCount,
  onReason,
  error,
  countErrors,
}) => {
  const { t } = useTranslation('pantry');
  const today = useToday();
  const { canEditItems } = usePantryPermissions(row.pantryId);
  const offersFreezer = row.mayBeFrozen ? canEditItems : false;
  const variantStyles = styles.useVariants({ isOpen });
  const item = useRef<ViewInstance>(null);
  const scrollToView = useScrollToView();
  // Each step of its slide open lays it out again, so the sheet follows it.
  const keepInView = () => {
    if (isOpen && item.current) scrollToView?.(item.current);
  };
  const picked = values?.answer ?? null;
  const reason = values?.reason ?? DEFAULT_WASTE_REASON;
  const count = picked === 'SOME_LEFT' ? values?.count : undefined;
  const refinement = refinementOf(row, picked);
  const showsDetail = isOpen && refinement !== null;
  const chosen = chosenFirst(row, picked);
  const frozenNotes = frozenNotesOf(row, picked);

  return (
    <View ref={item} onLayout={keepInView}>
      <Card
        elevation="flat"
        padding="none"
        style={variantStyles.card}
        testID={pantryTestIDs.stockCheckRow(row.id)}
      >
        <View style={variantStyles.answers}>
          <AppPressable
            onPress={onToggle}
            style={variantStyles.head}
            accessibilityRole="button"
            accessibilityState={{ expanded: showsDetail }}
          >
            <RowThumbnail uri={row.photoUrl} />
            <View style={variantStyles.what}>
              <Text role="heading">{row.name}</Text>
              <Text role="body" tone="secondary">
                {amountText(row, count, t)}
              </Text>
            </View>
            {refinement === null ? null : <ExpandChevron expanded={isOpen} />}
          </AppPressable>
          {evidence.length > 0 ? (
            <Text role="caption" tone="secondary">
              {evidence.join(' · ')}
            </Text>
          ) : null}
          <View style={commonStyles.chipGrid}>
            {firstAnswers(row, picked, offersFreezer).map(answer => (
              <Chip
                key={answer}
                label={t(FIRST_ANSWER_LABELS[answer])}
                selected={answer === chosen}
                // Its own answer opens a folded row: given again, it would drop the detail.
                onPress={() =>
                  !isOpen && answer === chosen ? onToggle() : onAnswer(answer)
                }
                testID={pantryTestIDs.stockCheckAnswer(row.id, answer)}
              />
            ))}
          </View>
          {offersFreezer && picked === null && row.freeze ? (
            <Text role="caption" tone="secondary">
              {t('freeze.suggestion', {
                duration: frozenDuration(row.freeze, today, t),
              })}
            </Text>
          ) : null}
          {!isOpen && picked === 'THREW_OUT' ? (
            <Text role="caption" tone="secondary">
              {threwOutText(reason, t)}
            </Text>
          ) : null}
          {error ? (
            <Text role="error" tone="error">
              {error}
            </Text>
          ) : null}
        </View>
        <Reveal open={showsDetail}>
          <View style={variantStyles.detail}>
            {picked === 'STILL_GOOD' && row.stillGood ? (
              <Text role="caption" tone="secondary">
                {t('stillGood.askAgain', {
                  duration: spanOf(
                    daysUntilExpiry(row.stillGood.expiresOn, today),
                    t,
                  ),
                })}
              </Text>
            ) : null}
            {frozenNotes.length > 0 ? (
              <Text role="caption" tone="secondary">
                {frozenNotes.map(note => t(FROZEN_NOTE_LABELS[note])).join(' ')}
              </Text>
            ) : null}
            {refinement !== null ? (
              <View style={variantStyles.linkRow}>
                <TextLink
                  label={t(REFINEMENT_LABELS[refinement.to])}
                  onPress={() => onAnswer(refinement.to)}
                  // The way back has no ID: its answer's chip carries that one.
                  testID={
                    refinement.opens
                      ? pantryTestIDs.stockCheckAnswer(row.id, refinement.to)
                      : undefined
                  }
                />
              </View>
            ) : null}
            {count ? (
              <StockCountFields
                opening={row.opening}
                values={count}
                onChange={onCount}
                errors={countErrors}
              />
            ) : null}
            {picked === 'THREW_OUT' ? (
              <CollapsibleChipPicker
                label={t('recordWaste.wasteReason')}
                options={WASTE_REASON_OPTIONS.map(({ labelKey, value }) => ({
                  label: t(labelKey),
                  value,
                }))}
                selectedValue={reason}
                onSelect={onReason}
              />
            ) : null}
          </View>
        </Reveal>
      </Card>
    </View>
  );
};

const styles = StyleSheet.create(theme => ({
  card: {
    variants: {
      // The wider outline grows inward, so opening a row moves nothing in it.
      isOpen: {
        true: {
          borderWidth: theme.borderWidth.medium,
          borderColor: theme.colors.primary,
          padding: theme.spacing.md - theme.borderWidth.medium,
        },
        false: {
          padding: theme.spacing.md - theme.borderWidth.hairline,
        },
      },
    },
  },
  answers: {
    gap: theme.spacing.sm,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  what: {
    flex: 1,
  },
  detail: {
    gap: theme.spacing.md,
    paddingTop: theme.spacing.md,
  },
  // A row, so the link keeps its own width rather than the column's.
  linkRow: {
    flexDirection: 'row',
  },
}));
