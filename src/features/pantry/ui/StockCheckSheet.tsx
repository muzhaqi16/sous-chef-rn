import React, { useState } from 'react';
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
import { formatRelativeToNow } from '#utils/formatters/date';
import type { Translate } from '#i18n/types';
import type { StockDoubtReason } from '#entities/pantryItem/domain/stockCheck';
import { useOpening } from '#hooks/ui/useOpening';
import { reportValidationErrors } from '#utils/validation/common';
import {
  useStockCheck,
  useStockCheckOf,
  type StockCheckRow,
} from '../hooks/useStockCheck';
import { pantryTestIDs } from '../testIDs';
import { StockCheckItem } from '../components/StockCheckItem';
import {
  countEvent,
  onlyAsked,
  stockCountDefaults,
  type CountContext,
  type StockCountValues,
} from '#features/pantry/utils/stockCountFormConfig';
import {
  amountGivenBy,
  stockCheckChoice,
  stockCheckSchema,
  type GivenAnswer,
  type StockCheckFormValues,
  type StockCheckRowValues,
} from '#features/pantry/utils/stockCheckFormConfig';
import { checkFound } from '../domain/stockCheck';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { useRanOutText } from '#features/catalog/hooks/useRanOutText';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';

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
  const ranOutText = useRanOutText();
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
  } = useForm<StockCheckFormValues, CountContext>({
    resolver: yupResolver(stockCheckSchema),
    defaultValues: { rows: {} },
    context: {
      wholeOneOf: rowId =>
        rows.find(({ id }) => id === rowId)?.opening.wholeOne,
    },
  });
  useSheetUnsavedInput(isDirty);
  const answers = useWatch({ control, name: 'rows' });
  // One row is answered at a time: opening another folds it.
  const [openId, setOpenId] = useState<string | null>(null);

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

  const choose = (row: StockCheckRow, next: GivenAnswer) => {
    setOpenId(row.id);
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
    const { refused, unsent, frozen: moved } = await answer(answered);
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
    // A move to the freezer that failed has said so, and is no find.
    const { right, changed, gone, frozen } = checkFound(
      recorded.filter(
        ({ row, isFrozen }) =>
          !isFrozen || moved.some(({ id }) => id === row.id),
      ),
    );
    const found = [
      right > 0 && t('pantryScreen.stockCheckRight', { count: right }),
      changed > 0 && t('pantryScreen.stockCheckChanged', { count: changed }),
      gone > 0 && t('pantryScreen.stockCheckAreGone', { count: gone }),
      frozen > 0 && t('pantryScreen.stockCheckAreFrozen', { count: frozen }),
    ].filter(Boolean);
    if (found.length > 0) {
      toastService.success(found.join(', '), {
        detail: ranOutText(recorded.map(({ row }) => row.id)) ?? undefined,
        action:
          frozen > 0
            ? {
                label: t('freeze.undo'),
                onPress: () => moved.forEach(({ undo }) => undo()),
              }
            : undefined,
      });
    }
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
    setOpenId(refused[0]?.pantryItemId ?? null);
  };

  const submit = handleSubmit(onValid, invalid => {
    const wrong = rows.find(({ id }) => invalid.rows?.[id]);
    if (wrong) setOpenId(wrong.id);
    reportValidationErrors(invalid);
  });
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
      {checked.map(({ row, evidence }) => (
        <StockCheckItem
          key={row.id}
          row={row}
          evidence={evidence.filter(part => !shared.includes(part))}
          values={answers[row.id]}
          isOpen={row.id === openId}
          onToggle={() => setOpenId(open => (open === row.id ? null : row.id))}
          onAnswer={next => choose(row, next)}
          onCount={changed => changeCount(row.id, changed)}
          onReason={reason =>
            setValue(`rows.${row.id}.reason`, reason, { shouldDirty: true })
          }
          error={errors.rows?.[row.id]?.answer?.message}
          countErrors={errors.rows?.[row.id]?.count}
        />
      ))}
      {errors.root?.noneAnswered ? (
        <Text role="error" tone="error">
          {errors.root.noneAnswered.message}
        </Text>
      ) : null}
    </>
  );
};

/**
 * A refused row's answer, asked again over the stack as it is now: a level goes
 * back to where that stands, so saving it unmoved undoes no one's use.
 */
const refusedValues = (
  values: StockCheckRowValues | undefined,
): StockCheckRowValues => {
  const count = values?.count;
  const asRecorded: Pick<StockCountValues, 'amount' | 'by'> = {
    amount: null,
    by: 'preset',
  };
  return {
    ...values,
    seen: undefined,
    ...(count && {
      count: {
        ...count,
        ...(count.by === 'level' && asRecorded),
        left: null,
      },
    }),
  };
};

/**
 * Up to five doubtful stacks, each answered Still have or Gone, or frozen where
 * its date is near or past, with another amount and Threw out one tap further.
 * Only answered rows are sent; closing leaves the rest as they were.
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
    gap: theme.spacing.md,
  },
}));
