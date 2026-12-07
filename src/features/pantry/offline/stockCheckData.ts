/**
 * The stock check on the device: the held stacks it asks about, each with
 * what the person sees of it, and the write that records what was found
 * against the version each was answered at.
 */
import { useSyncExternalStore } from 'react';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { openSeen, see } from '#apollo/pendingWrites/seen';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { settleMutation } from '#apollo/utils/settleMutation';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import type {
  StackAnswer,
  StackToCheck,
  StockCheckChoice,
} from '#features/pantry/domain/stockCheck';
import { useToday } from '#hooks/app/useToday';
import { useTranslation } from '#i18n';
import { useRows } from '#replica/useRow';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { generateEntityId } from '#utils/generateEntityId';
import { isRecord } from '#utils/isRecord';
import {
  recordPantryStockCheckWrite,
  type StockCheckInputs,
} from './localWrites';

const toStackToCheck = (stack: PantryItemRow): StackToCheck => ({
  id: stack.id,
  pantryId: stack.pantryId,
  name: stack.itemName,
  amountLeft: stack.amountLeft,
  unitSymbol: stack.unit.symbol,
  contents:
    stack.packageSize && stack.netWeightUnit
      ? {
          unitId: stack.netWeightUnit.id,
          unitSymbol: stack.netWeightUnit.symbol,
        }
      : null,
  expiresOn: stack.expiresOn,
  stillGoodStepDays: stack.stillGoodStepDays,
  stillGoodKind: stack.stillGoodKind,
  seen: see(stack),
});

const STOCK_CHECK = operationNameOf(recordPantryStockCheckWrite.document);

const subscribeToQueue = (onChange: () => void) =>
  queueStore.subscribe(onChange);
const refusedChanges = () => queueStore.getRefused();

/** The stacks a refused stock check named: each waits to be answered again. */
function useRefusedCheckStacks(): ReadonlySet<string> {
  const refused = useSyncExternalStore(subscribeToQueue, refusedChanges);
  return new Set(
    refused.flatMap(({ operationName, variables }) => {
      const input: unknown = variables.input;
      if (operationName !== STOCK_CHECK || !isRecord(input)) return [];
      const entries: unknown = input.entries;
      return Array.isArray(entries)
        ? entries.flatMap((entry: unknown) =>
            isRecord(entry) && typeof entry.pantryItemId === 'string'
              ? [entry.pantryItemId]
              : [],
          )
        : [];
    }),
  );
}

/**
 * The named stacks still to check, live, in that order: null where the device
 * holds none whole, or holds it empty, as the server checks only stock it
 * holds, unless a refused check of it waits to be answered again.
 */
export function useStacksLeftToCheck(
  ids: readonly string[],
): (StackToCheck | null)[] {
  const waiting = useRefusedCheckStacks();
  return useRows(PANTRY_ITEM_TABLE, ids).map(stack =>
    stack && (stack.quantity > 0 || waiting.has(stack.id))
      ? toStackToCheck(stack)
      : null,
  );
}

/** The stacks of `ids`, live, in that order; null where the device holds none whole. */
export function useStacksToCheck(
  ids: readonly string[],
): (StackToCheck | null)[] {
  return useRows(PANTRY_ITEM_TABLE, ids).map(stack =>
    stack ? toStackToCheck(stack) : null,
  );
}

/**
 * What the server records for an answer: an absolute count, never a delta, and
 * the packages as stated, what is left in an open one going with them. Still
 * have confirms and moves nothing.
 */
const heldAfter = (choice: StockCheckChoice): number | null => {
  switch (choice.answer) {
    case 'SOME_LEFT':
      return choice.quantity;
    case 'USED_UP':
    case 'THREW_OUT':
      return 0;
    case 'STILL_HAVE':
    case 'STILL_GOOD':
    default:
      return null;
  }
};

/** What became of one pantry's check: `sent` is false when nothing of it went. */
export interface RecordedCheck {
  readonly sent: boolean;
  /** The rows the server refused, with its code and the input it names. */
  readonly refused: readonly {
    readonly pantryItemId: string;
    readonly code: string | null;
    readonly field: string | null;
  }[];
}

/**
 * Records one pantry's answers, each against the version its stack was
 * answered at. A check belongs to one pantry.
 */
export function useRecordStockCheck() {
  const { t } = useTranslation();
  const today = useToday();
  const settle: WriteSettle = { fallback: t('pantryScreen.stockCheckFailed') };
  const record = useLocalWrite(recordPantryStockCheckWrite, settle);

  return async (
    pantryId: string,
    answers: readonly StackAnswer[],
  ): Promise<RecordedCheck> => {
    const locked = answers.flatMap(answer => {
      const lock = openSeen(answer.seen, answer.id);
      return lock ? [{ ...answer, version: lock.version }] : [];
    });
    if (locked.length < answers.length) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('PantryItem')),
        { ...settle, document: recordPantryStockCheckWrite.document },
      );
      return { sent: false, refused: [] };
    }
    const checkedAt = new Date().toISOString();
    const inputs: StockCheckInputs = {
      pantryId,
      now: checkedAt,
      rows: locked.map(({ id, name, stillGood, choice }) => ({
        pantryItemId: id,
        itemName: name,
        held: heldAfter(choice),
        ...(choice.answer === 'SOME_LEFT' &&
          choice.contents && { remainingNetWeight: choice.contents.amount }),
        ...(choice.answer === 'STILL_GOOD' &&
          stillGood && { stillGood: { ...stillGood, today } }),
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
          entries: locked.map(({ id, version, choice }) => ({
            pantryItemId: id,
            answer: choice.answer,
            expectedVersion: version,
            ...(choice.answer === 'SOME_LEFT'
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
            ...(choice.answer === 'THREW_OUT'
              ? { wasteReason: choice.reason }
              : {}),
          })),
        },
      },
      inputs,
    );
    const refused = (appliedPayload(settled.data)?.results ?? []).flatMap(
      result =>
        result.success
          ? []
          : [
              {
                pantryItemId: result.pantryItemId,
                code: result.failure?.code ?? null,
                field: result.failure?.issues[0]?.path ?? null,
              },
            ],
    );
    return { sent: settled.status !== 'failed', refused };
  };
}
