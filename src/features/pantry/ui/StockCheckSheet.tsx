import React from 'react';
import { View } from 'react-native';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation, type TranslationKey } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { DataStateView } from '#components/organisms/DataStateView';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import { Text } from '#components/atoms/Text';
import { TextLink } from '#components/atoms/TextLink';
import { ChipScrollRow } from '#components/molecules/ChipScrollRow';
import { formatRelativeToNow } from '#utils/formatters/date';
import type { Translate } from '#i18n/types';
import type {
  StockCheckAnswer,
  StockDoubtReason,
} from '#entities/pantryItem/domain/stockCheck';
import { frozenDuration } from '#domain/expiry';
import { useToday } from '#hooks/app/useToday';
import { useOpening } from '#hooks/ui/useOpening';
import { reportValidationErrors } from '#utils/validation/common';
import {
  DEFAULT_WASTE_REASON,
  WASTE_REASON_OPTIONS,
} from '#features/pantry/utils/wasteReasons';
import { CollapsibleChipPicker } from '../components/CollapsibleChipPicker';
import {
  useStockCheck,
  useStockCheckOf,
  type StockCheckRow,
} from '../hooks/useStockCheck';
import { useFreezeStack } from '../hooks/useFreezeStack';
import { usePantryPermissions } from '../hooks/usePantryPermissions';
import { pantryTestIDs } from '../testIDs';
import { StockCountFields } from '../components/StockCountFields';
import {
  countEvent,
  onlyAsked,
  stockCountDefaults,
  type StockCountValues,
} from '../components/stockCountFormConfig';
import {
  amountGivenBy,
  stockCheckChoice,
  stockCheckSchema,
  type StockCheckFormValues,
  type StockCheckRowValues,
} from '../components/stockCheckFormConfig';
import { checkFound } from '../domain/stockCheck';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';

/** A row whose date has come is vouched for, Still good, rather than only held. */
const stillOf = (row: StockCheckRow): StockCheckAnswer =>
  row.stillGood ? 'STILL_GOOD' : 'STILL_HAVE';

/**
 * The row's held answer: as picked once picked, since a Still good's save moves
 * the date on at once and the row then reads as not yet due.
 */
const heldAnswerOf = (
  row: StockCheckRow,
  picked: StockCheckAnswer | null,
): StockCheckAnswer =>
  picked === 'STILL_GOOD' || picked === 'STILL_HAVE' ? picked : stillOf(row);

/** The two first answers; Gone is Used up, a correction to zero. */
const choicesOf = (
  row: StockCheckRow,
  picked: StockCheckAnswer | null,
): { key: StockCheckAnswer; label: TranslationKey<'pantry'> }[] => {
  const held = heldAnswerOf(row, picked);
  return [
    {
      key: held,
      label:
        held === 'STILL_GOOD'
          ? 'pantryScreen.stockCheckStillGood'
          : 'pantryScreen.stockCheckStillHave',
    },
    { key: 'USED_UP', label: 'pantryScreen.stockCheckGone' },
  ];
};

/** The first answer a picked answer shows as chosen. */
const shownChoice = (
  row: StockCheckRow,
  picked: StockCheckAnswer | null,
): StockCheckAnswer | null => {
  switch (picked) {
    case null:
      return null;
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
 * have opens another amount, Gone opens Threw out with its reason.
 */
const refinementOf = (
  row: StockCheckRow,
  picked: StockCheckAnswer | null,
): {
  to: StockCheckAnswer;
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
    case null:
    default:
      return null;
  }
};

/**
 * The server's evidence on a row, in the app's words. The date it was last
 * confirmed says "not checked in a while" with the time in it, so it stands in
 * for that reason; a stack the server gave no answer for is not known.
 */
const evidenceOf = (row: StockCheckRow, t: Translate<'pantry'>): string[] => {
  const confirmed = row.lastConfirmedAt
    ? t('pantryScreen.stockLastConfirmed', {
        when: formatRelativeToNow(new Date(row.lastConfirmedAt)),
      })
    : null;
  const reasons = row.reasons.flatMap(reason => {
    if (reason === 'NOT_CONFIRMED_RECENTLY' && confirmed) {
      return [];
    }
    const key = reasonLabel(reason);
    return key ? [t(key)] : [];
  });
  return [
    ...(row.level === null ? [t('pantryScreen.stockLevelUnknown')] : []),
    ...reasons,
    ...(confirmed ? [confirmed] : []),
  ];
};

/** Why the server doubts a stack, in the app's words; null for one this build predates. */
const reasonLabel = (
  reason: StockDoubtReason,
): TranslationKey<'pantry'> | null => {
  switch (reason) {
    case 'NOT_CONFIRMED_RECENTLY':
      return 'pantryScreen.stockDoubtNotConfirmed';
    case 'PAST_EXPIRY':
      return 'pantryScreen.stockDoubtPastExpiry';
    case 'PAST_PREDICTED_RUN_OUT':
      return 'pantryScreen.stockDoubtPastRunOut';
    case 'PREDICTED_RUN_OUT_SOON':
      return 'pantryScreen.stockDoubtRunOutSoon';
    default:
      return null;
  }
};

interface StockCheckSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** The stacks to check, as a reminder names them; else the pantry's doubtful ones. */
  pantryItemIds?: readonly string[];
  /** A round was recorded or queued: the stacks whose answers were, less those the server refused. */
  onSaved?: (recordedIds: readonly string[]) => void;
}

type StockCheck = ReturnType<typeof useStockCheck>;

type StockCheckFormProps = Pick<
  StockCheck,
  'rows' | 'asking' | 'state' | 'retry' | 'answer'
> & {
  onDismiss: () => void;
  onSaved?: StockCheckSheetProps['onSaved'];
  /** What a check with nothing left to ask says. */
  empty?: EmptyStateProps;
};

/** One opening's answers: a stack still listed next time is asked afresh. */
const StockCheckForm: React.FC<StockCheckFormProps> = ({
  rows,
  asking,
  state,
  retry,
  answer,
  onDismiss,
  onSaved,
  empty,
}) => {
  const { t } = useTranslation('pantry');
  const {
    control,
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    reset,
    trigger,
    getValues,
    formState: { errors, isSubmitting, isSubmitted, isDirty },
  } = useForm<StockCheckFormValues>({
    resolver: yupResolver(stockCheckSchema),
    defaultValues: { rows: {} },
  });
  useSheetUnsavedInput(isDirty);
  const answers = useWatch({ control, name: 'rows' });
  const today = useToday();
  const freezeStack = useFreezeStack();
  const { canEditItems } = usePantryPermissions();

  // Why an answer was refused is said until the row is answered again.
  const setCount = (id: string, count: StockCountValues | undefined) => {
    setValue(`rows.${id}.count`, count, { shouldDirty: true });
    clearErrors(`rows.${id}`);
  };

  const changeCount = (id: string, changed: Partial<StockCountValues>) => {
    setCount(id, {
      ...stockCountDefaults,
      ...getValues(`rows.${id}.count`),
      ...changed,
    });
    if (isSubmitted) void trigger(`rows.${id}.count`);
  };

  const choose = (row: StockCheckRow, next: StockCheckAnswer) => {
    setValue(`rows.${row.id}.answer`, next, { shouldDirty: true });
    setValue(`rows.${row.id}.seen`, row.seen);
    setCount(row.id, next === 'SOME_LEFT' ? stockCountDefaults : undefined);
    clearErrors('root.noneAnswered');
  };

  // While today's answer is on its way, yesterday's evidence is not shown.
  // What every row shares is said once, above them.
  const checked = rows.map(row => ({
    row,
    evidence: asking ? [] : evidenceOf(row, t),
  }));
  const [first] = checked;
  const shared = (first?.evidence ?? []).filter(part =>
    checked.every(({ evidence }) => evidence.includes(part)),
  );

  const onValid = async (values: StockCheckFormValues) => {
    const answered = rows.flatMap(row => {
      const says = stockCheckChoice(row, values.rows[row.id]);
      if (!says) return [];
      const seen = values.rows[row.id]?.seen;
      return [{ row: seen === undefined ? row : { ...row, seen }, ...says }];
    });
    if (answered.length === 0) {
      setError('root.noneAnswered', {
        message: t('pantryScreen.stockCheckNoneAnswered'),
      });
      return;
    }
    const { refused, unsent } = await answer(answered);
    if (unsent.length === answered.length) return;
    const failed = new Set([
      ...unsent,
      ...refused.map(({ pantryItemId }) => pantryItemId),
    ]);
    const recorded = answered.filter(({ row }) => !failed.has(row.id));
    for (const { row } of recorded) {
      const given = values.rows[row.id];
      if (given?.answer === 'SOME_LEFT' && given.count) {
        Telemetry.trackEvent('stock_counted', {
          where: 'stock_check',
          ...countEvent(row.opening, given.count),
        });
      }
      const by = amountGivenBy(row, given);
      if (by) {
        Telemetry.trackEvent('package_amount_stated', {
          where: 'stock_check',
          by,
        });
      }
    }
    const { right, changed, gone } = checkFound(recorded);
    const found = [
      right > 0 && t('pantryScreen.stockCheckRight', { count: right }),
      changed > 0 && t('pantryScreen.stockCheckChanged', { count: changed }),
      gone > 0 && t('pantryScreen.stockCheckAreGone', { count: gone }),
    ].filter(Boolean);
    if (found.length > 0) toastService.success(found.join(', '));
    onSaved?.(recorded.map(({ row }) => row.id));
    if (refused.length === 0 && unsent.length === 0) {
      onDismiss();
      return;
    }

    reset(
      {
        rows: {
          ...Object.fromEntries(unsent.map(id => [id, values.rows[id]])),
          ...Object.fromEntries(
            refused.map(({ pantryItemId }) => [
              pantryItemId,
              refusedValues(values.rows[pantryItemId]),
            ]),
          ),
        },
      },
      { keepDefaultValues: true },
    );
    for (const { pantryItemId, why } of refused) {
      setError(`rows.${pantryItemId}.answer`, { message: why });
    }
  };

  const submit = handleSubmit(onValid, reportValidationErrors);
  const save = () => {
    for (const { id, opening } of rows) {
      const count = getValues(`rows.${id}.count`);
      if (count) setValue(`rows.${id}.count`, onlyAsked(opening, count));
    }
    return submit();
  };

  return (
    <>
      <SheetHeaderSlot>
        <SheetHeader
          title={t('pantryScreen.stockCheckTitle')}
          onClose={onDismiss}
          // Nothing left to answer, nothing to save.
          confirm={
            state === 'empty'
              ? undefined
              : {
                  onPress: () => {
                    void save();
                  },
                  loading: isSubmitting,
                  testID: pantryTestIDs.stockCheckSave,
                }
          }
        />
      </SheetHeaderSlot>
      {/* A check the device cannot read says so, never an empty check. */}
      {rows.length === 0 ? (
        <DataStateView state={state} onRetry={retry} empty={empty} />
      ) : null}
      {shared.length > 0 ? (
        <Text role="caption" tone="secondary">
          {shared.join(' · ')}
        </Text>
      ) : null}
      {checked.map(({ row, evidence }) => {
        const picked = answers[row.id]?.answer ?? null;
        const rowError = errors.rows?.[row.id]?.answer?.message;
        const own = evidence.filter(part => !shared.includes(part));
        const refinement = refinementOf(row, picked);
        const count = answers[row.id]?.count;
        return (
          <View
            key={row.id}
            style={styles.row}
            testID={pantryTestIDs.stockCheckRow(row.id)}
          >
            <View style={styles.rowHead}>
              <Text role="bodyStrong" style={styles.name}>
                {row.name}
              </Text>
              <Text role="body" tone="secondary">
                {row.amount}
              </Text>
            </View>
            {own.length > 0 ? (
              <Text role="caption" tone="secondary">
                {own.join(' · ')}
              </Text>
            ) : null}
            <ChipScrollRow
              options={choicesOf(row, picked).map(({ key, label }) => ({
                key,
                label: t(label),
                testID: pantryTestIDs.stockCheckAnswer(row.id, key),
              }))}
              // No answer yet is an empty selection, never a placeholder key.
              selected={shownChoice(row, picked) ?? []}
              onSelect={key => choose(row, key)}
              edgeFadeColor="surface"
            />
            {refinement ? (
              <View style={styles.linkRow}>
                <TextLink
                  label={t(refinement.label)}
                  onPress={() => choose(row, refinement.to)}
                  // The way back has no ID: its answer's chip carries that one.
                  testID={
                    refinement.opens
                      ? pantryTestIDs.stockCheckAnswer(row.id, refinement.to)
                      : undefined
                  }
                />
              </View>
            ) : null}
            {/* Where the food goes, not how much is left: saved at once, no answer. */}
            {row.freeze && canEditItems && picked === null ? (
              <View style={styles.linkRow}>
                <TextLink
                  label={t('freeze.suggestion', {
                    duration: frozenDuration(row.freeze, today, t),
                  })}
                  onPress={() => {
                    void freezeStack(row.id);
                  }}
                  testID={pantryTestIDs.stockCheckFreeze(row.id)}
                />
              </View>
            ) : null}
            {picked === 'SOME_LEFT' && count ? (
              <StockCountFields
                opening={row.opening}
                values={count}
                onChange={changed => changeCount(row.id, changed)}
                errors={errors.rows?.[row.id]?.count}
              />
            ) : null}
            {picked === 'THREW_OUT' ? (
              <CollapsibleChipPicker
                label={t('recordWaste.wasteReason')}
                options={WASTE_REASON_OPTIONS.map(({ labelKey, value }) => ({
                  label: t(labelKey),
                  value,
                }))}
                selectedValue={answers[row.id]?.reason ?? DEFAULT_WASTE_REASON}
                onSelect={reason =>
                  setValue(`rows.${row.id}.reason`, reason, {
                    shouldDirty: true,
                  })
                }
              />
            ) : null}
            {rowError ? (
              <Text role="error" tone="error">
                {rowError}
              </Text>
            ) : null}
          </View>
        );
      })}
      {errors.root?.noneAnswered ? (
        <Text role="error" tone="error">
          {errors.root.noneAnswered.message}
        </Text>
      ) : null}
    </>
  );
};

/**
 * A refused row's answer, asked again over the stack as it is now: the open
 * one goes back to where that stands, so saving it unmoved undoes no one's use.
 */
const refusedValues = (
  values: StockCheckRowValues | undefined,
): StockCheckRowValues => ({
  ...values,
  seen: undefined,
  ...(values?.count && {
    count: { ...values.count, level: null, left: null },
  }),
});

/**
 * Up to five doubtful stacks, each answered Still have or Gone, with another
 * amount and Threw out one tap further. Only answered rows are sent; closing leaves
 * the rest as they were.
 */
export const StockCheckSheet: React.FC<StockCheckSheetProps> = ({
  visible,
  onDismiss,
  pantryItemIds,
  onSaved,
}) => {
  const doubtful = useStockCheck(visible && !pantryItemIds);
  // Asked whatever `visible` is, so a reminder's rows stay while it closes.
  const named = useStockCheckOf(pantryItemIds ?? null);
  const { rows, asking, state, retry, answer } = pantryItemIds
    ? named
    : doubtful;
  const opening = useOpening(visible);
  const { t } = useTranslation('pantry');
  // A reminder's stacks can all be gone by the time it is opened.
  const empty: EmptyStateProps | undefined = pantryItemIds
    ? {
        title: t('pantryScreen.stockCheckAllGoneTitle'),
        description: t('pantryScreen.stockCheckAllGoneBody'),
      }
    : undefined;

  return (
    <Sheet
      mode="form"
      visible={visible}
      onDismiss={onDismiss}
      headerFromContent
      contentContainerStyle={styles.content}
    >
      {opening ? (
        <StockCheckForm
          key={opening.id}
          rows={rows}
          asking={asking}
          state={state}
          retry={retry}
          answer={answer}
          onDismiss={onDismiss}
          onSaved={onSaved}
          empty={empty}
        />
      ) : null}
    </Sheet>
  );
};

const styles = StyleSheet.create(theme => ({
  content: {
    gap: theme.spacing.lg,
  },
  row: {
    gap: theme.spacing.sm,
  },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: theme.spacing.sm,
  },
  name: {
    flex: 1,
  },
  // A row, so the link keeps its own width rather than the column's.
  linkRow: {
    flexDirection: 'row',
  },
}));
