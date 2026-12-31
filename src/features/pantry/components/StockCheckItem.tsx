import React, { useRef } from 'react';
import { View, type ViewInstance } from 'react-native';
import type { FieldErrors } from 'react-hook-form';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslationKey } from '#i18n';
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
import { countedAmount } from '#entities/pantryItem/domain/countEntry';
import { leftAsRead } from '#entities/pantryItem/domain/stockDisplay';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { useToday } from '#hooks/app/useToday';
import { commonStyles } from '#styles/commonStyles';
import { formatQuantityWithUnit } from '#utils/formatQuantity';
import { usePantryPermissions } from '../hooks/usePantryPermissions';
import type { StockCheckRow } from '../hooks/useStockCheck';
import { pantryTestIDs } from '../testIDs';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
  wasteReasonLabel,
} from '../utils/wasteReasons';
import { CollapsibleChipPicker } from './CollapsibleChipPicker';
import { StockCountFields } from './StockCountFields';
import type {
  GivenAnswer,
  StockCheckRowValues,
} from '#features/pantry/utils/stockCheckFormConfig';
import {
  enteredBy,
  type StockCountValues,
} from '#features/pantry/utils/stockCountFormConfig';

/** A row whose date has come is vouched for, Still good, rather than only held. */
const stillOf = (row: StockCheckRow): GivenAnswer =>
  row.stillGood ? 'STILL_GOOD' : 'STILL_HAVE';

/**
 * The row's held answer: as picked once picked, since a Still good's save moves
 * the date on at once and the row then reads as not yet due.
 */
const heldAnswerOf = (
  row: StockCheckRow,
  picked: GivenAnswer | null,
): GivenAnswer =>
  picked === 'STILL_GOOD' || picked === 'STILL_HAVE' ? picked : stillOf(row);

interface FirstAnswer {
  key: GivenAnswer;
  label: TranslationKey<'pantry'>;
}
const GONE: FirstAnswer = {
  key: 'USED_UP',
  label: 'pantryScreen.stockCheckGone',
};
const FROZE_IT: FirstAnswer = { key: 'FROZE_IT', label: 'freeze.stated' };

/** The first answers; Gone is Used up, a correction to zero. */
const choicesOf = (
  row: StockCheckRow,
  picked: GivenAnswer | null,
  offersFreezer: boolean,
): FirstAnswer[] => {
  const held = heldAnswerOf(row, picked);
  return [
    {
      key: held,
      label:
        held === 'STILL_GOOD'
          ? 'pantryScreen.stockCheckStillGood'
          : 'pantryScreen.stockCheckStillHave',
    },
    GONE,
    // Saving it moves its date on, and the answer given stays shown.
    ...(offersFreezer || picked === 'FROZE_IT' || picked === 'FROZE_LATE'
      ? [FROZE_IT]
      : []),
  ];
};

/** The first answer a picked answer shows as chosen. */
const shownChoice = (
  row: StockCheckRow,
  picked: GivenAnswer | null,
): GivenAnswer | null => {
  switch (picked) {
    case null:
      return null;
    case 'FROZE_IT':
    case 'FROZE_LATE':
      return 'FROZE_IT';
    case 'USED_UP':
    case 'THREW_OUT':
      return 'USED_UP';
    case 'STILL_HAVE':
    case 'STILL_GOOD':
    case 'SOME_LEFT':
    default:
      return heldAnswerOf(row, picked);
  }
};

/**
 * The detail a first answer opens, one tap further, and the way back: Still
 * have opens another amount, Gone opens Threw out with its reason, and Froze it
 * asks of food past its date whether it went in before.
 */
const refinementOf = (
  row: StockCheckRow,
  picked: GivenAnswer | null,
): {
  to: GivenAnswer;
  label: TranslationKey<'pantry'>;
  opens: boolean;
} | null => {
  switch (picked) {
    case 'STILL_HAVE':
    case 'STILL_GOOD':
      return {
        to: 'SOME_LEFT',
        label: 'pantryScreen.stockCheckDifferentAmount',
        opens: true,
      };
    case 'SOME_LEFT':
      return {
        to: stillOf(row),
        label: 'pantryScreen.stockCheckAmountRight',
        opens: false,
      };
    case 'USED_UP':
      return {
        to: 'THREW_OUT',
        label: 'pantryScreen.stockCheckThrewItOut',
        opens: true,
      };
    case 'THREW_OUT':
      return {
        to: 'USED_UP',
        label: 'pantryScreen.stockCheckUsedUp',
        opens: false,
      };
    case 'FROZE_IT':
      return row.isPastDate
        ? { to: 'FROZE_LATE', label: 'freeze.afterDate', opens: true }
        : null;
    case 'FROZE_LATE':
      return { to: 'FROZE_IT', label: 'freeze.beforeDate', opens: false };
    case null:
    default:
      return null;
  }
};

/** What an answer of frozen does to a date that had passed. */
const frozenNoteOf = (
  row: StockCheckRow,
  picked: GivenAnswer | null,
): TranslationKey<'pantry'>[] => {
  if (picked === 'FROZE_LATE') return ['freeze.staysPast'];
  if (picked !== 'FROZE_IT' || !row.isPastDate) return [];
  return row.spoilsUnseen
    ? ['freeze.countedBefore', 'stillGood.unseen']
    : ['freeze.countedBefore'];
};

/** What a row's count comes to; null where it leaves the amount as recorded. */
const amountAfter = (
  { opening }: StockCheckRow,
  count: StockCountValues,
): string | null => {
  const entered = enteredBy(opening, count);
  if (entered.went === 'nowhere') return null;
  const { quantity, unit } = countedAmount(opening, entered);
  return formatQuantityWithUnit(leftAsRead(quantity, 'COUNT'), unit);
};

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
  const chosen = shownChoice(row, picked);
  const frozenNote = frozenNoteOf(row, picked);
  const after = count ? amountAfter(row, count) : null;
  const amount =
    row.amount !== null && after !== null
      ? t('unitChange.beforeAfter', { before: row.amount, after })
      : row.amount;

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
                {amount}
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
            {choicesOf(row, picked, offersFreezer).map(({ key, label }) => (
              <Chip
                key={key}
                label={t(label)}
                selected={key === chosen}
                // Its own answer opens a folded row: given again, it would drop the detail.
                onPress={() =>
                  !isOpen && key === chosen ? onToggle() : onAnswer(key)
                }
                testID={pantryTestIDs.stockCheckAnswer(row.id, key)}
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
              {`${t('pantryItemDetail.batch.wasted')} · ${wasteReasonLabel(
                reason,
                t,
              )}`}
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
            {frozenNote.length > 0 ? (
              <Text role="caption" tone="secondary">
                {frozenNote.map(line => t(line)).join(' ')}
              </Text>
            ) : null}
            {refinement !== null ? (
              <View style={variantStyles.linkRow}>
                <TextLink
                  label={t(refinement.label)}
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
