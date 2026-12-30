import { skipToken, useApolloClient, useQuery } from '@apollo/client/react';
import {
  countOpeningOf,
  type CountOpening,
} from '#entities/pantryItem/domain/countEntry';
import type {
  StockConfidence,
  StockDoubtReason,
} from '#entities/pantryItem/domain/stockCheck';
import { imageUrl } from '#domain/image';
import type { RefusalKind } from '#domain/refusal';
import type { Seen } from '#domain/seen';
import { errorService } from '#services/errorService';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import { useToday } from '#hooks/app/useToday';
import { useDayConfirmedRead } from '#hooks/apollo/useDayConfirmedRead';
import { useIsApiUnavailable } from '#store/useAppStore';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import type { ReadingSystem } from '#domain/measure';
import { formatAmountLeft } from '#features/pantry/hooks/usePantryItemTransformation';
import {
  isPastDate,
  spoilsUnseen,
  stillGoodMove,
  suggestedFreeze,
  type FrozenDate,
  type StillGoodMove,
} from '#domain/expiry';
import { useTranslation, type TranslateFn } from '#i18n';
import { dedupeById } from '#utils/dedupeById';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import {
  useMoveToFreezer,
  type FrozenStack,
} from '#features/pantry/hooks/useFreezeStack';
import {
  useRestockExtra,
  type BoughtExtra,
} from '#features/pantry/hooks/useRecordCount';
import type {
  StackToCheck,
  StockCheckChoice,
} from '#features/pantry/domain/stockCheck';
import {
  forgetStockToConfirm,
  useRecordStockCheck,
  useStacksLeftToCheck,
} from '#features/pantry/offline/stockCheckData';
import {
  StockCheckOfStacksDocument,
  StockToConfirmDocument,
  type StockToConfirmQuery,
} from './useStockCheck.generated';

/** A stack to check, as the sheet shows it. */
export interface StockCheckRow {
  id: string;
  /** The pantry its answer is recorded in. */
  pantryId: string;
  /** Where Still good moves its date, offered once the date has come. */
  stillGood: StillGoodMove | null;
  /** The date freezing would set, near enough its date to suggest it. */
  freeze: FrozenDate | null;
  /** Out of the freezer, with a date near or past that being frozen answers. */
  mayBeFrozen: boolean;
  /** Past its date: freezing keeps it as it is, good only if it went in before. */
  isPastDate: boolean;
  /** It can be unsafe with nothing to see or smell. */
  spoilsUnseen: boolean;
  /** What the household sees of it: a count found against it fails if it moved. */
  seen: Seen;
  name: string;
  photoUrl: string | null;
  /** What the pantry says is left, "2 lb"; null until the device holds its unit. */
  amount: string | null;
  /** What a count of it opens on. */
  opening: CountOpening;
  level: StockConfidence | null;
  reasons: readonly StockDoubtReason[];
  /** When the stack's amount was last confirmed, as the server dates it. */
  lastConfirmedAt: string | null;
}

export interface StockCheckAnswered {
  /** Rows the server refused, to look at again. `why` is the app's own words for the refusal, never the server's. */
  refused: { pantryItemId: string; why: string }[];
  /** Rows whose pantry's check failed to send: nothing of theirs was recorded. */
  unsent: string[];
  /** Rows now in the freezer; a move that failed has said so itself. */
  frozen: FrozenStack[];
}

/** Why the server refused one row, in the app's words. */
const refusalOf = (
  kind: RefusalKind,
  code: string | null,
  t: TranslateFn<'pantry'>,
): string => {
  if (kind === 'versionConflict') return t('pantryScreen.stockCheckStale');
  return errorService.messageForCode(
    code ?? '',
    t,
    t('pantryScreen.stockCheckFailed'),
  );
};

/** A stack the server names for a check, and how sure it is of it. */
type NamedStack = NonNullable<
  StockToConfirmQuery['pantry']
>['stockToConfirm'][number];

/** A stack as the check shows it; how sure the server is only once it is today's. */
const toStockCheckRow = (
  stack: StackToCheck,
  { stockConfidence }: Pick<NamedStack, 'stockConfidence'>,
  system: ReadingSystem,
  confirmed: boolean,
  today: string,
): StockCheckRow => {
  const stillGood = stillGoodMove(stack, today);
  const freeze = suggestedFreeze(stack, today);
  return {
    id: stack.id,
    pantryId: stack.pantryId,
    stillGood,
    freeze,
    mayBeFrozen: !stack.isInFreezer && (stillGood !== null || freeze !== null),
    isPastDate: isPastDate(stack, today),
    spoilsUnseen: spoilsUnseen(stack),
    seen: stack.seen,
    name: stack.name,
    photoUrl: imageUrl(stack.stack.image),
    amount: formatAmountLeft(stack.stack, system),
    opening: countOpeningOf(stack.stack, stack.batches, system),
    ...(confirmed
      ? {
          level: stockConfidence?.level ?? null,
          reasons: stockConfidence?.reasons ?? [],
          lastConfirmedAt: stockConfidence?.lastConfirmedAt ?? null,
        }
      : { level: null, reasons: [], lastConfirmedAt: null }),
  };
};

/**
 * The stacks an answer names, as the pantry's rows hold them: one not held,
 * or held empty, is left out.
 */
function useNamedStacks(
  named: readonly NamedStack[],
  system: ReadingSystem,
  confirmed: boolean,
  today: string,
): StockCheckRow[] {
  const stacks = useStacksLeftToCheck(named.map(({ id }) => id));
  return named.flatMap((entry, at) => {
    const stack = stacks[at];
    return stack
      ? [toStockCheckRow(stack, entry, system, confirmed, today)]
      : [];
  });
}

/** What an answer reads off its row: a detail screen answers one stack too. */
export type AnsweredRow = Pick<
  StockCheckRow,
  'id' | 'pantryId' | 'seen' | 'name' | 'stillGood'
>;

/** One row's answer, and the stock found beyond it that was just bought. */
export interface RowAnswer {
  row: AnsweredRow;
  choice: StockCheckChoice;
  bought?: BoughtExtra | null;
  /** It was frozen: the answer goes first, as freezing leaves a passed date. */
  isFrozen?: boolean;
}

/**
 * Sends the answered rows only, each against what the household saw of it:
 * one check per pantry the rows are in, as a check belongs to one pantry, then
 * for a row it recorded, a restock of what was bought and the freezer.
 * `onAnswered` runs for each pantry whose check the server recorded.
 */
function useAnswerRows(onAnswered?: (pantryId: string) => void) {
  const { t } = useTranslation('pantry');
  const record = useRecordStockCheck();
  const restockExtra = useRestockExtra({ quiet: true });
  const moveToFreezer = useMoveToFreezer();

  const answerIn = async (
    pantryId: string,
    answers: readonly RowAnswer[],
  ): Promise<StockCheckAnswered> => {
    const { sent, isAnswered, refused } = await record(
      pantryId,
      answers.map(({ row, choice }) => ({
        id: row.id,
        name: row.name,
        seen: row.seen,
        stillGood: row.stillGood,
        choice,
      })),
    );
    if (isAnswered) onAnswered?.(pantryId);
    const unrecorded = new Set(refused.map(({ pantryItemId }) => pantryItemId));
    const recorded = sent
      ? answers.filter(({ row }) => !unrecorded.has(row.id))
      : [];
    for (const { row, bought } of recorded) {
      if (bought) void restockExtra(row.id, bought);
    }
    const frozen = await Promise.all(
      recorded
        .filter(({ isFrozen }) => isFrozen)
        .map(({ row }) => moveToFreezer(row.id)),
    );
    return {
      unsent: sent ? [] : answers.map(({ row }) => row.id),
      refused: refused.map(({ pantryItemId, kind, code }) => ({
        pantryItemId,
        why: refusalOf(kind, code, t),
      })),
      frozen: frozen.filter(stack => stack !== null),
    };
  };

  return async (answers: readonly RowAnswer[]): Promise<StockCheckAnswered> => {
    const pantryIds = [...new Set(answers.map(({ row }) => row.pantryId))];
    const refused: StockCheckAnswered['refused'] = [];
    const unsent: string[] = [];
    const frozen: FrozenStack[] = [];
    for (const pantryId of pantryIds) {
      const outcome = await answerIn(
        pantryId,
        answers.filter(({ row }) => row.pantryId === pantryId),
      );
      refused.push(...outcome.refused);
      unsent.push(...outcome.unsent);
      frozen.push(...outcome.frozen);
    }
    return { refused, unsent, frozen };
  };
}

/**
 * Answers given outside the pantry's own check, which then asks again what is
 * left: it would otherwise ask about these stacks for the rest of the day.
 */
export function useStockCheckAnswer() {
  const { cache } = useApolloClient();
  return useAnswerRows(pantryId => forgetStockToConfirm(cache, pantryId));
}

/**
 * What the stock check sheet reads, whichever stacks it checks. Declared, so a
 * read of either hook's members through one binding is a read of these.
 */
export interface StockCheckSource {
  rows: StockCheckRow[];
  /** The read is still on its way: what the rows say is not known yet. */
  asking: boolean;
  state: DataState;
  /** Asks again after a failed read. */
  retry: () => void;
  answer: ReturnType<typeof useStockCheckAnswer>;
}

/**
 * The selected pantry's stacks most worth a "still have it?" check today, at
 * most five in the server's order, and the write that records what was found.
 * A check is never forced: answering some rows, or none, leaves the rest as
 * they were.
 */
export function useStockCheck(enabled = true): StockCheckSource {
  const { pantry } = useCurrentPantry();
  const today = useToday();
  const system = useReadingSystem();
  const apiUnavailable = useIsApiUnavailable();
  const pantryId = pantry?.id;
  // Cached without its day: a new day shows the last check until it is
  // confirmed, and until then how sure the server is reads as unknown.
  const dayRead = useDayConfirmedRead(
    enabled && pantryId ? `${today}:${pantryId}` : null,
  );
  const { data, loading, error, refetch, variables } = useQuery(
    StockToConfirmDocument,
    enabled && pantryId
      ? { variables: { pantryId, today }, ...dayRead.policy }
      : skipToken,
  );
  // Offline the device answers the read itself, with whatever day it holds:
  // only the API's answer is today's.
  dayRead.markAnswered(
    data && !loading && !error && !apiUnavailable
      ? `${variables.today}:${variables.pantryId}`
      : null,
  );
  // A saved round puts this check away for the day, and one with a refused row
  // stays open on the rows it has.
  const answer = useAnswerRows();

  // The subject guard: an answer for another pantry or day is not this one's.
  const held = data?.pantry?.id === pantryId ? data?.pantry : null;
  const rows = useNamedStacks(
    held?.stockToConfirm ?? [],
    system,
    dayRead.isConfirmed,
    today,
  );
  const state: DataState = useDataState({
    loading,
    error,
    hasResult: !!held,
    skipped: !enabled || !pantryId,
    isEmpty: rows.length === 0,
  });

  return {
    rows,
    // Today's answer, not any answer: yesterday's doubt shows while it loads.
    asking: !dayRead.isConfirmed && loading,
    state,
    retry: () => {
      void refetch();
    },
    answer,
  };
}

/** Whether a read asked for these ids; a list variable may be sent as one id. */
const sameIds = (asked: unknown, ids: readonly string[]) =>
  Array.isArray(asked) &&
  asked.length === ids.length &&
  asked.every((id, at) => id === ids[at]);

/**
 * A check of the stacks named, as a reminder names them: each read as it is
 * now (a merged one as its survivor, a gone one left out) and answered through
 * the same write as the pantry's own check.
 */
export function useStockCheckOf(
  pantryItemIds: readonly string[] | null,
): StockCheckSource {
  const today = useToday();
  const system = useReadingSystem();
  const ids = pantryItemIds?.length ? pantryItemIds : null;
  const { data, loading, error, refetch, variables } = useQuery(
    StockCheckOfStacksDocument,
    ids ? { variables: { ids: [...ids], today } } : skipToken,
  );
  const answer = useStockCheckAnswer();

  // skipToken keeps the last run's answer, which is another reminder's.
  const held =
    ids && sameIds(variables.ids, ids) ? data?.pantryItemsByIds : undefined;
  // One entry per id: a gone stack reads null, and two ids merged into one
  // stack read it twice.
  const stacks = dedupeById(
    (held ?? []).flatMap(stack => (stack ? [stack] : [])),
  );
  const rows = useNamedStacks(stacks, system, true, today);
  const state: DataState = useDataState({
    loading,
    error,
    hasResult: !!held,
    skipped: !ids,
    isEmpty: rows.length === 0,
  });

  return {
    rows,
    asking: loading,
    state,
    retry: () => {
      void refetch();
    },
    answer,
  };
}
