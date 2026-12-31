import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import type { WasteReason } from '#entities/pantryItem/domain/usage';
import { useRanOutText } from '#features/catalog/hooks/useRanOutText';
import {
  checkFound,
  type GivenAnswer,
} from '#features/pantry/domain/stockCheck';
import type {
  StockCheckRow,
  StockCheckSource,
} from '#features/pantry/hooks/useStockCheck';
import {
  amountGivenBy,
  refusedValues,
  stockCheckChoice,
  stockCheckSchema,
  type StockCheckFormValues,
} from '#features/pantry/utils/stockCheckFormConfig';
import { foundText } from '#features/pantry/utils/stockCheckText';
import {
  countEvent,
  onlyAsked,
  stockCountDefaults,
  type CountContext,
  type StockCountValues,
} from '#features/pantry/utils/stockCountFormConfig';
import { useTranslation } from '#i18n';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { reportValidationErrors } from '#utils/validation/common';

interface StockCheckFormOptions
  extends Pick<StockCheckSource, 'rows' | 'answer'> {
  /** Every answer given was recorded or queued. */
  onDone: () => void;
  /** A round was recorded or queued: the stacks whose answers were, less those the server refused. */
  onSaved?: (recordedIds: readonly string[]) => void;
}

/**
 * One check's answers and their save. A row the server refused, or one whose
 * check could not be sent, keeps its answer to be saved again.
 */
export function useStockCheckForm({
  rows,
  answer,
  onDone,
  onSaved,
}: StockCheckFormOptions) {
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

  const chooseReason = (id: string, reason: WasteReason) =>
    setValue(`rows.${id}.reason`, reason, { shouldDirty: true });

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
    const found = checkFound(
      recorded.filter(
        ({ row, isFrozen }) =>
          !isFrozen || moved.some(({ id }) => id === row.id),
      ),
    );
    const says = foundText(found, t);
    if (says) {
      toastService.success(says, {
        detail: ranOutText(recorded.map(({ row }) => row.id)) ?? undefined,
        action:
          found.frozen > 0
            ? {
                label: t('freeze.undo'),
                onPress: () => moved.forEach(({ undo }) => undo()),
              }
            : undefined,
      });
    }
    onSaved?.(recorded.map(({ row }) => row.id));
    if (refused.length === 0 && unsent.length === 0) {
      onDone();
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

  return {
    answers,
    errors,
    isDirty,
    isSaving: isSubmitting,
    /** The row being answered. */
    openId,
    toggle: (id: string) => setOpenId(open => (open === id ? null : id)),
    choose,
    chooseReason,
    changeCount,
    save,
  };
}
