import React from 'react';
import { StyleSheet } from 'react-native-unistyles';
import { useTranslation } from '#i18n';
import { Sheet } from '#components/templates/Sheet';
import { useSheetUnsavedInput } from '#components/templates/SheetCloseGuard';
import { SheetHeader } from '#components/templates/SheetHeader';
import { SheetHeaderSlot } from '#components/templates/SheetHeaderSlot';
import { DataStateView } from '#components/organisms/DataStateView';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import { Text } from '#components/atoms/Text';
import { useOpening } from '#hooks/ui/useOpening';
import {
  useStockCheck,
  useStockCheckOf,
  type StockCheckSource,
} from '../hooks/useStockCheck';
import { useStockCheckForm } from '../hooks/useStockCheckForm';
import { pantryTestIDs } from '../testIDs';
import { StockCheckItem } from '../components/StockCheckItem';
import { evidenceOnRows } from '../utils/stockCheckText';

interface StockCheckSheetProps {
  visible: boolean;
  onDismiss: () => void;
  /** The stacks to check, as a reminder names them; else the pantry's doubtful ones. */
  pantryItemIds?: readonly string[];
  /** A round was recorded or queued: the stacks whose answers were, less those the server refused. */
  onSaved?: (recordedIds: readonly string[]) => void;
}

interface StockCheckFormProps
  extends StockCheckSource,
    Pick<StockCheckSheetProps, 'onDismiss' | 'onSaved'> {
  /** What a check with nothing left to ask says. */
  empty?: EmptyStateProps;
}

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
    answers,
    errors,
    isDirty,
    isSaving,
    openId,
    toggle,
    choose,
    chooseReason,
    changeCount,
    save,
  } = useStockCheckForm({ rows, answer, onDone: onDismiss, onSaved });
  useSheetUnsavedInput(isDirty);
  // While today's answer is on its way, yesterday's evidence is not shown.
  const { shared, own } = evidenceOnRows(asking ? [] : rows, t);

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
                  loading: isSaving,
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
      {rows.map((row, at) => (
        <StockCheckItem
          key={row.id}
          row={row}
          evidence={own[at] ?? []}
          values={answers[row.id]}
          isOpen={row.id === openId}
          onToggle={() => toggle(row.id)}
          onAnswer={next => choose(row, next)}
          onCount={changed => changeCount(row.id, changed)}
          onReason={reason => chooseReason(row.id, reason)}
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
