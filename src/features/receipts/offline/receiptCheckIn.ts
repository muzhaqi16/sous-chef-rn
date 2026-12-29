import type { ApolloCache } from '@apollo/client';
import type { CreateReceiptCheckInInput } from '#graphql/generated/schemaTypes';
import type { ReplayReconcilerTable } from '#apollo/offlineQueue/types';
import type { Refusal } from '#apollo/pendingWrites/types';
import {
  extractMutationPayload,
  firstIssuePath,
  namedSegments,
} from '#apollo/utils/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  receiptLineOfPurchase,
  settleSavedCheckIn,
  unchooseSavedStore,
  type CheckInLineOutcome,
} from '../store/receiptDraftStore';
import { forgetReceipt } from './forgetReceipt';

/**
 * What a check-in's settle reads from what was sent: true of the input this
 * build builds, and of one read back from the queue.
 */
interface CheckInSent {
  id: string;
  pantryId: string;
  storeId?: string | null;
  lines: readonly {
    /** Minted per receipt line, so it names the line it is. */
    purchaseId?: string | null;
    pantryItemId?: string | null;
    shoppingListItemId?: string | null;
    item?: { inline?: { id?: string | null } | null } | null;
  }[];
}

/** One line's outcome, with the item and stack the API recorded it as. */
export interface CheckInLineResult extends CheckInLineOutcome {
  /** `errorId` names the server's log entry, for diagnostics only. */
  failure?: {
    code: string;
    field?: string | null;
    errorId?: string | null;
  } | null;
  item?: { id: string } | null;
  pantryItem?: { id: string } | null;
}

/**
 * Results as the receipt lines they answer: a result's `index` is its place in
 * the send, and the line sent there names its receipt line by its purchase id.
 */
function receiptLineOutcomes<Result extends CheckInLineOutcome>(
  input: CheckInSent,
  results: readonly Result[],
): Result[] {
  return results.flatMap(result => {
    const purchaseId = input.lines[result.index]?.purchaseId;
    const index = purchaseId ? receiptLineOfPurchase(purchaseId) : null;
    return index === null ? [] : [{ ...result, index }];
  });
}

/**
 * Settles the saved receipt holding `checkInId`. One this ends drops its
 * lookups, as leaving its review does.
 */
export function settleReceiptCheckIn(
  cache: ApolloCache,
  checkInId: string,
  outcomes: readonly CheckInLineOutcome[],
): void {
  const ended = settleSavedCheckIn(checkInId, outcomes);
  if (ended) forgetReceipt(cache, ended.parseId ?? ended.serverParse?.id);
}

const idOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

const refOf = (value: unknown) =>
  isRecord(value) && typeof value.id === 'string' ? { id: value.id } : null;

const inlineOf = (item: unknown) =>
  isRecord(item) ? { inline: refOf(item.inline) } : null;

// A queued entry's input, read back from JSON field by field.
const checkInSentOf = (variables: { input?: unknown }): CheckInSent | null => {
  const { input } = variables;
  if (
    !isRecord(input) ||
    typeof input.id !== 'string' ||
    typeof input.pantryId !== 'string' ||
    !Array.isArray(input.lines)
  ) {
    return null;
  }
  return {
    id: input.id,
    pantryId: input.pantryId,
    storeId: idOrNull(input.storeId),
    lines: input.lines.map((line: unknown) =>
      isRecord(line)
        ? {
            purchaseId: idOrNull(line.purchaseId),
            pantryItemId: idOrNull(line.pantryItemId),
            shoppingListItemId: idOrNull(line.shoppingListItemId),
            item: inlineOf(line.item),
          }
        : {},
    ),
  };
};

/** The line's field a refusal is on: `lines[2].stockAmount.packages` is `stockAmount`. */
const lineFieldOf = (issues: unknown): string | null =>
  namedSegments(firstIssuePath(issues))[1] ?? null;

/** Each line's outcome as a check-in's answer states it, sent now or replayed. */
export const resultsOf = (data: unknown): CheckInLineResult[] => {
  const payload: unknown = extractMutationPayload(data);
  if (!isRecord(payload) || !Array.isArray(payload.results)) return [];
  return payload.results.flatMap((result: unknown) =>
    isRecord(result) &&
    typeof result.index === 'number' &&
    typeof result.didSucceed === 'boolean'
      ? [
          {
            index: result.index,
            didSucceed: result.didSucceed,
            failure:
              isRecord(result.failure) &&
              typeof result.failure.code === 'string'
                ? {
                    code: result.failure.code,
                    field: lineFieldOf(result.failure.issues),
                    errorId:
                      typeof result.failure.errorId === 'string'
                        ? result.failure.errorId
                        : null,
                  }
                : null,
            item: refOf(result.item),
            pantryItem: refOf(result.pantryItem),
          },
        ]
      : [],
  );
};

/**
 * A queued check-in the server answered: a merged stack's queued writes move to
 * it, and the saved receipt is told which lines landed.
 */
export const reconcileReceiptCheckInReplay: ReplayReconcilerTable[string] = (
  cache,
  variables,
  data,
  adopt,
) => {
  const input = checkInSentOf(variables);
  if (!input) return;
  const results = resultsOf(data);
  for (const { index, didSucceed: success, pantryItem } of results) {
    const mintedId = input.lines[index]?.pantryItemId;
    if (success && mintedId && pantryItem && pantryItem.id !== mintedId) {
      adopt?.({ mintedId, survivingId: pantryItem.id, version: undefined });
    }
  }
  settleReceiptCheckIn(cache, input.id, receiptLineOutcomes(input, results));
};

/**
 * A queued check-in an earlier send already recorded (`AlreadyApplied`): its
 * lines landed, though the answer naming each was lost, so they settle as added.
 */
export const settleConvergedReceiptCheckIn: ReplayReconcilerTable[string] = (
  cache,
  variables,
) => {
  const input = checkInSentOf(variables);
  if (!input) return;
  const landed = input.lines.map((_line, index) => ({
    index,
    didSucceed: true,
  }));
  settleReceiptCheckIn(cache, input.id, receiptLineOutcomes(input, landed));
};

const STORE_FIELD: string = 'storeId' satisfies keyof CreateReceiptCheckInInput;

/**
 * A check-in refused whole on its store: the receipt lets go of that pick, as
 * the server refuses it again on every send.
 */
export function letGoOfRefusedStore(
  field: string | null | undefined,
  storeId: string | null | undefined,
): void {
  if (field === STORE_FIELD && storeId) unchooseSavedStore(storeId);
}

/**
 * A queued check-in refused for good: the receipt reads its lines back to
 * send. Nothing landed, so the receipt stays open and its lookups stay.
 */
export function refuseReceiptCheckIn({ variables, field }: Refusal): void {
  const input = checkInSentOf(variables);
  if (!input) return;
  const refused = input.lines.map((_line, index) => ({
    index,
    didSucceed: false,
  }));
  settleSavedCheckIn(input.id, receiptLineOutcomes(input, refused));
  letGoOfRefusedStore(field, input.storeId);
}
