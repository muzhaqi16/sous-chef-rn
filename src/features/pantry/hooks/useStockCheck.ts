import { skipToken, useApolloClient, useQuery } from '@apollo/client/react';
import { heldReplica } from '#replica/heldReplica';
import {
  StockCheckAnswer,
  type StockConfidence,
  type StockDoubtReason,
  type WasteReason,
} from '#graphql/generated/schemaTypes';
import { errorService } from '#services/errorService';
import { isVersionConflictCode } from '#utils/errors/versionConflict';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { generateEntityId } from '#utils/generateEntityId';
import { useDataState, type DataState } from '#hooks/data/useDataState';
import { useToday } from '#hooks/app/useToday';
import { useDayConfirmedRead } from '#hooks/apollo/useDayConfirmedRead';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useReadingSystem } from '#hooks/settings/useReadingSystem';
import { formatReading, readingOf, type ReadingSystem } from '#domain/measure';
import { stillGoodMove, type StillGoodMove } from '#domain/expiry';
import { useTranslation } from '#i18n';
import { dedupeById } from '#utils/dedupeById';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import type { StockCheckInputs } from '#features/pantry/offline/localWrites';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { useRowFragmentList } from '#replica/useRowFragment';
import {
  StockCheckOfStacksDocument,
  StockToConfirmDocument,
  UseStockCheck_PantryItemFragmentDoc,
  type StockToConfirmQuery,
  type UseStockCheck_PantryItemFragment,
} from './useStockCheck.generated';
import {
  leaveStockCheck,
  recordPantryStockCheckWrite,
} from '#features/pantry/offline/localWrites';

/** A stack to check, as the sheet shows it. */
export interface StockCheckRow {
  id: string;
  /** The pantry its answer is recorded in. */
  pantryId: string;
  /** Where Still good moves its date, offered once the date has come. */
  stillGood: StillGoodMove | null;
  /** The version the household saw: a count found against it fails if it moved. */
  version: number;
  name: string;
  /** What the pantry says is left, "2 lb". */
  amount: string;
  /** The stack's own unit, which "Some left" is counted in. */
  unitSymbol: string;
  /** The unit what a package holds is counted in: "Some left" can count it too. */
  contents: {
    unitId: string;
    unitSymbol: string;
  } | null;
  level: StockConfidence | null;
  reasons: readonly StockDoubtReason[];
  /** When the stack's amount was last confirmed, as the server dates it. */
  lastConfirmedAt: string | null;
}

/**
 * One row's answer. "Some left" states what is there, in the stack's unit;
 * with `contents`, the packages found and what they hold, as a recount does.
 */
export type StockCheckChoice =
  | { answer: typeof StockCheckAnswer.StillHave }
  | { answer: typeof StockCheckAnswer.StillGood }
  | {
      answer: typeof StockCheckAnswer.SomeLeft;
      quantity: number;
      contents?: { amount: number; unitId: string };
    }
  | { answer: typeof StockCheckAnswer.UsedUp }
  | { answer: typeof StockCheckAnswer.ThrewOut; reason: WasteReason };

export interface StockCheckAnswered {
  /** Rows the server refused, each with why and the field it names: to look at again. */
  /** `why` is the app's own words for the refusal, never the server's. */
  refused: { pantryItemId: string; why: string; field: string | null }[];
  /** Rows whose pantry's check failed to send: nothing of theirs was recorded. */
  unsent: string[];
}

/**
 * What the server records for an answer: an absolute count, never a delta, and
 * the packages as stated, what is left in an open one going with them. Still
 * have confirms and moves nothing.
 */
const heldAfter = (choice: StockCheckChoice): number | null => {
  switch (choice.answer) {
    case StockCheckAnswer.SomeLeft:
      return choice.quantity;
    case StockCheckAnswer.UsedUp:
    case StockCheckAnswer.ThrewOut:
      return 0;
    case StockCheckAnswer.StillHave:
    case StockCheckAnswer.StillGood:
    default:
      return null;
  }
};

/** Why the server refused one row, in the app's words. */
const refusalOf = (
  code: string | null | undefined,
  t: ReturnType<typeof useTranslation>['t'],
): string => {
  if (isVersionConflictCode(code)) return t('pantryScreen.stockCheckStale');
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
  stack: UseStockCheck_PantryItemFragment,
  { stockConfidence }: Pick<NamedStack, 'stockConfidence'>,
  system: ReadingSystem,
  confirmed: boolean,
  today: string,
): StockCheckRow => ({
  id: stack.id,
  pantryId: stack.pantryId,
  stillGood: stillGoodMove(stack, today),
  version: stack.version,
  name: stack.itemName,
  amount: formatReading(readingOf(stack.amountLeft, system)),
  unitSymbol: stack.unit.symbol,
  contents:
    stack.packageSize && stack.netWeightUnit
      ? {
          unitId: stack.netWeightUnit.id,
          unitSymbol: stack.netWeightUnit.symbol,
        }
      : null,
  ...(confirmed
    ? {
        level: stockConfidence?.level ?? null,
        reasons: stockConfidence?.reasons ?? [],
        lastConfirmedAt: stockConfidence?.lastConfirmedAt ?? null,
      }
    : { level: null, reasons: [], lastConfirmedAt: null }),
});

/** The stacks an answer names, as the pantry's rows hold them; one not held is left out. */
function useNamedStacks(
  named: readonly NamedStack[],
  system: ReadingSystem,
  confirmed: boolean,
  today: string,
): StockCheckRow[] {
  const stacks = useRowFragmentList(PANTRY_ITEM_TABLE, {
    fragment: UseStockCheck_PantryItemFragmentDoc,
    fragmentName: 'useStockCheck_pantryItem',
    ids: named.map(({ id }) => id),
  });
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
  'id' | 'pantryId' | 'version' | 'name' | 'stillGood'
>;

/**
 * Sends the answered rows only, each against the version the household saw:
 * one check per pantry the rows are in, as a check belongs to one pantry.
 */
export function useStockCheckAnswer() {
  const { t } = useTranslation();
  const today = useToday();
  const client = useApolloClient();
  const record = useLocalWrite(recordPantryStockCheckWrite, {
    fallback: t('pantryScreen.stockCheckFailed'),
  });

  const answerIn = async (
    pantryId: string,
    answers: readonly { row: AnsweredRow; choice: StockCheckChoice }[],
  ): Promise<StockCheckAnswered> => {
    const checkedAt = new Date().toISOString();
    const inputs: StockCheckInputs = {
      pantryId,
      now: checkedAt,
      rows: answers.map(({ row, choice }) => ({
        pantryItemId: row.id,
        itemName: row.name,
        held: heldAfter(choice),
        ...(choice.answer === StockCheckAnswer.SomeLeft &&
          choice.contents && { remainingNetWeight: choice.contents.amount }),
        ...(choice.answer === StockCheckAnswer.StillGood &&
          row.stillGood && { stillGood: { ...row.stillGood, today } }),
      })),
    };
    const settled = await record.send(
      {
        today,
        input: {
          pantryId,
          // Kept on replay: the count is what was seen then, not when it lands.
          checkedAt,
          // The household's day, which a Still good moves a passed date on from.
          today,
          idempotencyKey: generateEntityId(),
          entries: answers.map(({ row, choice }) => ({
            pantryItemId: row.id,
            answer: choice.answer,
            expectedVersion: row.version,
            ...(choice.answer === StockCheckAnswer.SomeLeft
              ? {
                  quantity: choice.quantity,
                  ...(choice.contents
                    ? {
                        remainingNetWeight: choice.contents.amount,
                        remainingNetWeightUnitId: choice.contents.unitId,
                      }
                    : {}),
                }
              : {}),
            ...(choice.answer === StockCheckAnswer.ThrewOut
              ? { wasteReason: choice.reason }
              : {}),
          })),
        },
      },
      inputs,
    );
    const results = appliedPayload(settled.data)?.results ?? [];
    const refusedIds = new Set(
      results.flatMap(result => (result.success ? [] : [result.pantryItemId])),
    );
    // With the replica open the write changes rows, not this online list:
    // an emptied stack leaves it here, as the server leaves it out. A refused
    // row stays, to be answered again.
    const emptied = new Set(
      inputs.rows.flatMap(({ pantryItemId, held }) =>
        held === 0 && !refusedIds.has(pantryItemId) ? [pantryItemId] : [],
      ),
    );
    if (heldReplica() && settled.status !== 'failed' && emptied.size > 0) {
      leaveStockCheck(client.cache, pantryId, emptied);
    }
    return {
      unsent:
        settled.status === 'failed' ? answers.map(({ row }) => row.id) : [],
      refused: results
        .filter(result => !result.success)
        .map(result => ({
          pantryItemId: result.pantryItemId,
          why: refusalOf(result.failure?.code, t),
          field: result.failure?.issues[0]?.path ?? null,
        })),
    };
  };

  return async (
    answers: readonly { row: AnsweredRow; choice: StockCheckChoice }[],
  ): Promise<StockCheckAnswered> => {
    const pantryIds = [...new Set(answers.map(({ row }) => row.pantryId))];
    const refused: StockCheckAnswered['refused'] = [];
    const unsent: string[] = [];
    for (const pantryId of pantryIds) {
      const outcome = await answerIn(
        pantryId,
        answers.filter(({ row }) => row.pantryId === pantryId),
      );
      refused.push(...outcome.refused);
      unsent.push(...outcome.unsent);
    }
    return { refused, unsent };
  };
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
  const answer = useStockCheckAnswer();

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
