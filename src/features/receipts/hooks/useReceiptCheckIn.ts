import { useApolloClient } from '@apollo/client/react';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { askForReviewAfterSuccess } from '#services/telemetry/reviewPrompt';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { todayKey } from '#utils/dateUtils';
import { chunked } from '#utils/chunked';
import { errorService } from '#services/errorService';
import { toastService } from '#services/toastService';
import { Telemetry } from '#services/telemetry';
import { useTranslation } from '#i18n';
import type { Money } from '#domain/money';
import type { StoreChoice } from '#domain/stores';
import {
  hasAddedLines,
  useReceiptDraftActions,
  type PrintedStore,
} from '../store/receiptDraftStore';
import {
  orderDiscountInput,
  type CheckInLineToSend,
} from '../offline/checkInLine';
import {
  localCheckInLines,
  receiptUseOf,
  type CheckInInputs,
  type NewUsualStore,
} from '../offline/localWrites';
import {
  letGoOfRefusedStore,
  settleReceiptCheckIn,
  type CheckInLineResult,
} from '../offline/receiptCheckIn';
import { cappedNames } from '#utils/cappedNames';
import { createReceiptCheckInWrite } from '#features/receipts/offline/localWrites';

/** The API's cap on one request: a longer receipt goes in several, under one id. */
const LINES_PER_CHECK_IN = 50;

/** The error ids a failed check-in reports, for support to look up. */
const REPORTED_ERROR_IDS = 3;

/**
 * What every line was bought on, sent as given: the caller leaves out a field
 * it has no value for. Its amounts and its lines' are in the receipt's one
 * currency.
 */
export interface ReceiptToCheckIn {
  pantryId: string;
  /** The day it was bought on: `YYYY-MM-DD`. */
  purchasedOn: string;
  /** The moment it was bought, where the receipt printed a time. */
  purchasedAt?: string;
  /** The list its lines tick off. */
  shoppingListId?: string;
  /** The server's reading of it. */
  receiptParseId?: string;
  /** The shop as the phone read it. */
  merchant?: Partial<PrintedStore>;
  /** The header naming a shop no store stands for. */
  merchantHeader?: string;
  /** A discount on the whole order. */
  orderDiscount?: Money;
  /** One per send: a receipt over the API's cap goes as several. */
  checkInIds: readonly string[];
  /**
   * The receipt's store, or the create placing it: online, the check-in is
   * sent once the store exists, while its lines already show.
   */
  storeId?: string | Promise<string | undefined>;
  /**
   * Whether the store, once it exists, is new to the household, its use
   * dated `usedAt`.
   */
  newStoreOf?: (storeId: string, usedAt: string) => NewUsualStore | null;
}

type ReceiptFields = Omit<
  ReceiptToCheckIn,
  'checkInIds' | 'storeId' | 'newStoreOf'
>;

/** What a check-in learns once its store exists. */
type PlacedStore = { storeId?: string; newStore?: NewUsualStore };

export type ReceiptCheckInOutcome =
  /** Every send was answered; `failed` names the lines the API refused. */
  | {
      status: 'recorded';
      added: number[];
      failed: number[];
      newStore?: StoreChoice;
    }
  /** Kept for delivery: the lines are shown, and land once the API is reached. */
  | { status: 'queued'; newStore?: StoreChoice }
  /**
   * A send was refused whole: its lines and every later send's are withdrawn,
   * and an earlier send's stay recorded.
   */
  | { status: 'refused'; reason: string };

/**
 * Records a confirmed receipt in one call per 50 lines. Each line shows in the
 * pantry and list before its call fires and while it is queued, as a pending
 * layer per call; the answer keeps the lines the server took. The draft mints
 * its ids once, so nothing records twice.
 */
export function useReceiptCheckIn(listId: string | undefined) {
  const { t } = useTranslation('receipts');
  const client = useApolloClient();
  const { setCheckInState, remintCheckInId, markAdded, markUnsent } =
    useReceiptDraftActions();
  const createCheckIn = useLocalWrite(createReceiptCheckInWrite, {
    fallback: t('errors.addItemFailedRetry'),
    present: 'none',
  });

  // Names the refused lines and, when one code accounts for all of them, its
  // cause in the reader's language; never the server's text.
  const reportFailed = (
    lines: readonly CheckInLineToSend[],
    results: readonly CheckInLineResult[],
  ) => {
    const failedIndexes = new Set(
      results.filter(result => !result.didSucceed).map(result => result.index),
    );
    const failed = lines.filter(line => failedIndexes.has(line.index));
    const count = failed.length;
    if (count === 0) return;
    const names = cappedNames(
      failed.map(line => line.itemName.trim()).filter(name => name !== ''),
    ).shown;
    const codes = [
      ...new Set(
        results.flatMap(result =>
          result.didSucceed ? [] : result.failure?.code ?? '',
        ),
      ),
    ];
    const [code] = codes;
    const cause =
      codes.length === 1 && code && errorService.hasUserFriendlyMessage(code)
        ? errorService.messageForCode(code, t)
        : null;
    if (names) {
      toastService.error(
        cause
          ? t('receipts.review.failedLinesCause', { count, names, cause })
          : t('receipts.review.failedLines', { count, names }),
      );
    } else {
      toastService.error(
        cause
          ? t('receipts.review.failedLinesCountCause', { count, cause })
          : t('receipts.review.failedLinesCount', { count }),
      );
    }
    Telemetry.trackEvent('receipt_check_in_lines_failed', {
      failed_count: count,
      failed_codes: codes.filter(Boolean).sort().join(','),
      // How support finds the server's log for a failure nobody can reproduce.
      failed_error_ids: results
        .flatMap(result => result.failure?.errorId ?? [])
        .slice(0, REPORTED_ERROR_IDS)
        .join(','),
    });
  };

  /**
   * Shows a chunk's lines now and sends them on `turn`, with the store only
   * then known; a turn of null takes them back unsent.
   */
  const send = (
    receipt: ReceiptFields,
    checkIn: { id: string },
    lines: readonly CheckInLineToSend[],
    turn: Promise<PlacedStore | null>,
  ) => {
    const today = todayKey();
    const input = {
      ...receipt,
      orderDiscount: orderDiscountInput(receipt.orderDiscount),
      id: checkIn.id,
      today,
      lines: lines.map(line => line.input),
    };
    const inputs: CheckInInputs = {
      pantryId: receipt.pantryId,
      listId,
      lines: localCheckInLines(receipt.pantryId, lines),
      now: new Date().toISOString(),
    };
    return createCheckIn.send({ input }, inputs, {
      ready: async (write, amend) => {
        const placed = await turn;
        if (!placed) return null;
        const { newStore, ...store } = placed;
        if (newStore) amend({ newStore });
        return {
          ...write,
          variables: {
            ...write.variables,
            input: { ...input, ...store, id: checkIn.id },
          },
        };
      },
    });
  };

  /**
   * Shows every line at once, then sends each chunk of them naming the
   * receipt, once its store exists: the API adds each chunk's lines to it.
   */
  const checkIn = async (
    receipt: ReceiptToCheckIn,
    lines: readonly CheckInLineToSend[],
  ): Promise<ReceiptCheckInOutcome> => {
    setCheckInState('sending');
    const { checkInIds, storeId: placing, newStoreOf, ...fields } = receipt;
    const [receiptId] = checkInIds;
    // Read when each chunk goes, so one sent after a remint names the new id.
    const named = { id: receiptId ?? '' };
    const toChunks = receiptId ? chunked(lines, LINES_PER_CHECK_IN) : [];
    const chunks = toChunks.map(chunk => {
      let open: (placed: PlacedStore | null) => void = () => undefined;
      const turn = new Promise<PlacedStore | null>(resolve => {
        open = resolve;
      });
      return { chunk, open, sent: send(fields, named, chunk, turn) };
    });
    const isFirstAdd = !hasAddedLines();
    const countCheckIn = (state: 'recorded' | 'queued', went: number) => {
      if (!isFirstAdd || went === 0) return;
      Telemetry.trackEvent('receipt_checked_in', { lines: went, state });
    };
    // Shown, so added: a second Add must not send them again.
    markAdded(lines.map(line => line.index));
    // Every chunk waits on this turn with its lines on screen, so a store that
    // could not be placed sends them without one, never leaves them waiting.
    const storeId = await Promise.resolve(placing).catch((error: unknown) => {
      errorService.reportError(error, { operation: 'Place a receipt store' });
      return undefined;
    });
    const newStore = storeId
      ? newStoreOf?.(storeId, receiptUseOf(fields)) ?? undefined
      : undefined;
    const placed: PlacedStore = {
      ...(storeId ? { storeId } : {}),
      ...(newStore ? { newStore } : {}),
    };
    const learned = newStore ? { newStore: newStore.choice } : {};
    const added: number[] = [];
    const failed: number[] = [];
    let queued = 0;
    for (const [at, prepared] of chunks.entries()) {
      const { chunk, open, sent } = prepared;
      open(placed);
      let settled = await sent;
      // An id another user holds, or first sent for another pantry or list, is
      // replaced once, its lines' purchase ids still naming them.
      if (
        settled.status === 'failed' &&
        settled.failure?.code === ErrorCode.AlreadyExists
      ) {
        named.id = remintCheckInId(named.id);
        settled = await send(fields, named, chunk, Promise.resolve(placed));
      }
      if (settled.status === 'queued') {
        queued += chunk.length;
        continue;
      }
      if (settled.status === 'failed') {
        // Refused whole: its lines are back to send, and the later chunks,
        // never sent, are taken back out to add again.
        // One refused on a field of the receipt's own blames no line for it.
        const { code, field } = settled.failure ?? {};
        settleReceiptCheckIn(
          client.cache,
          named.id,
          chunk.map(line => ({
            index: line.index,
            didSucceed: false,
            failure: code && !field ? { code } : null,
          })),
        );
        letGoOfRefusedStore(field, storeId);
        const unsent = chunks.slice(at + 1);
        for (const later of unsent) {
          later.open(null);
          await later.sent;
        }
        markUnsent(
          unsent.flatMap(later => later.chunk.map(line => line.index)),
        );
        countCheckIn(queued > 0 ? 'queued' : 'recorded', added.length + queued);
        const reason = settled.failure?.body ?? t('errors.addItemFailedRetry');
        toastService.error(reason);
        return { status: 'refused', reason };
      }
      // Results index the send; the draft and the message name receipt lines.
      const sentResults: readonly CheckInLineResult[] =
        appliedPayload(settled.data)?.results ?? [];
      const results = sentResults.flatMap(result => {
        const sentLine = chunk[result.index];
        return sentLine ? [{ ...result, index: sentLine.index }] : [];
      });
      settleReceiptCheckIn(client.cache, named.id, results);
      reportFailed(chunk, results);
      for (const result of results) {
        (result.didSucceed ? added : failed).push(result.index);
      }
    }
    countCheckIn(queued > 0 ? 'queued' : 'recorded', added.length + queued);
    if (queued > 0) {
      setCheckInState('queued');
      askForReviewAfterSuccess();
      return { status: 'queued', ...learned };
    }
    if (added.length > 0) askForReviewAfterSuccess();
    return {
      status: 'recorded',
      added,
      failed,
      ...learned,
    };
  };

  return { checkIn };
}
