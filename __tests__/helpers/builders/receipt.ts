/**
 * A scanned receipt the device keeps while it is reviewed, and the API's
 * answer to its check-in. A test states only what it turns on; a receipt is
 * one page, scanned on 1 October 2026 and not read.
 */
import type { OperationVariables } from '@apollo/client';
import type { Unmasked } from '@apollo/client/masking';
import { see } from '#apollo/pendingWrites/seen';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import type {
  EarlierPurchase,
  PickedPurchase,
} from '#features/receipts/domain/earlierPurchase';
import type { CreateReceiptCheckInMutation } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import {
  useReceiptDraftStore,
  type ReceiptDraft,
} from '#features/receipts/store/receiptDraftStore';
import { inputOf, type MockPart } from '../apolloMockProvider';
import type { Seed } from './seed';

/** A receipt the device holds, as a finished scan saves it; it goes after the test. */
export const aReceipt = (receipt: Partial<ReceiptDraft> = {}): Seed => ({
  land() {
    useReceiptDraftStore.setState({
      draft: {
        pages: ['RECEIPT'],
        scannedAt: '2026-10-01T10:00:00.000Z',
        ...receipt,
      },
    });
  },
});

afterEach(() => {
  useReceiptDraftStore.setState({ draft: null });
});

/**
 * An earlier purchase as the line sheet offers it, read at `version` (3 unless
 * said): 12 pc, bought on 15 November 2026.
 */
export const anEarlierPurchase = ({
  id,
  version = 3,
  amount = '12 pc',
  boughtOn = '11/15/2026',
}: Partial<Omit<EarlierPurchase, 'seen'>> & {
  id: string;
  version?: number;
}): EarlierPurchase => ({
  id,
  seen: see({ id, version }),
  amount,
  boughtOn,
});

/** The earlier purchase a line is the receipt for, picked at `version`. */
export const pickedPurchase = (id: string, version = 3): PickedPurchase => {
  const { seen } = anEarlierPurchase({ id, version });
  return { id, seen };
};

/** A line as a check-in sends it. */
export interface SentCheckInLine {
  clientId: string;
  purchaseId: string;
  pantryItemId?: string | null;
  shoppingListItemId?: string | null;
  existingPurchase?: { id: string; version: number } | null;
  item: { id?: string | null; inline?: { id: string; name: string } | null };
}

/** The lines one check-in sent. */
export const sentLinesOf = (variables: Record<string, unknown>) =>
  (inputOf(variables) as { lines: SentCheckInLine[] }).lines;

// The names the API holds the builders' catalog items under.
const ITEM_NAMES: Partial<Record<string, string>> = {
  'cat-milk': 'Whole milk',
  'cat-bananas': 'Bananas',
};

/**
 * A check-in as the API answers it, for `EdgeServer.answersFrom`: each line
 * recorded as the item and under the stack it names, unless `refuses` it,
 * which fails with `failure`.
 */
export const checkInAnswer =
  ({
    refuses = () => false,
    failure = { code: ErrorCode.ValidationFailed, errorId: null },
  }: {
    refuses?: (line: SentCheckInLine) => boolean;
    failure?: { code: ErrorCode; errorId: string | null };
  } = {}) =>
  (
    variables: OperationVariables,
  ): MockPart<Unmasked<CreateReceiptCheckInMutation>> => ({
    createReceiptCheckIn: {
      __typename: 'CreateReceiptCheckInPayload',
      results: sentLinesOf(variables).map((line, index) => {
        if (refuses(line)) {
          return {
            index,
            clientId: line.clientId,
            success: false,
            failure,
            item: null,
            purchase: null,
            pantryItem: null,
            shoppingListItem: null,
          };
        }
        const { pantryId } = inputOf(variables);
        const itemId = line.item.id ?? line.item.inline?.id ?? 'cat-new';
        const itemName = line.item.inline?.name ?? ITEM_NAMES[itemId];
        return {
          index,
          clientId: line.clientId,
          success: true,
          failure: null,
          item: { id: itemId },
          pantryItem: line.pantryItemId
            ? {
                id: line.pantryItemId,
                ...(typeof pantryId === 'string' ? { pantryId } : {}),
                ...(itemName ? { itemName } : {}),
                itemId,
                item: { id: itemId },
              }
            : null,
          shoppingListItem: null,
        };
      }),
    },
  });
