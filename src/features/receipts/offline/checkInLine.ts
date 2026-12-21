import type {
  PantryItemSourceInput,
  ReceiptCheckInLineInput,
  UnitRefInput,
} from '#graphql/generated/schemaTypes';
import type { Money } from '#domain/money';
import type { HeldUnit, StockAmount } from '#domain/stockAmount';
import { stockAmountInputOf } from '#entities/pantryItem/stockAmountInput';
import { PIECE_REF } from '#entities/unit/domain/unit';
import type { LocalMoveArgs } from '#entities/shoppingList/localMove';
import { openSeen } from '#apollo/pendingWrites/seen';
import { toCents } from '../utils/money';
import type {
  CheckInLineIds,
  ReceiptLineChoice,
} from '../store/receiptDraftStore';
import type { ReceiptCandidate } from '../domain/receiptMatch';
import type { PickedPurchase } from '../domain/earlierPurchase';
import type { ReceiptReviewLine } from '../utils/receiptReviewLines';
import {
  printsNoAmount,
  receiptLineAmount,
  type ListLineAmount,
} from '../utils/receiptLineAmount';
import { currencyAmountInputOf } from '#entities/currency/moneyInput';

/**
 * What a line still lacks before the API can record it; `purchase`, the
 * earlier purchase it fills picked again.
 */
/** A discount on the whole order, as sent. */
export const orderDiscountInput = (discount: Money | undefined) =>
  discount && currencyAmountInputOf(discount);

export type CheckInLineNeed =
  | 'item'
  | 'unit'
  | 'sizeUnit'
  | 'amount'
  | 'quantity'
  | 'price'
  | 'purchase';

type CheckInLine =
  | { input: ReceiptCheckInLineInput; amount: StockAmount }
  | { needs: CheckInLineNeed };

/** An open list line a receipt line ticks off. */
export type CheckInListLine = ListLineAmount &
  LocalMoveArgs['item'] & { id: string };

/** A confirmed line, as the check-in sends it and the device shows it. */
export interface CheckInLineToSend {
  index: number;
  /** The name its pantry row shows until the server answers. */
  itemName: string;
  /** Whether it adds to the pantry, else only records what was paid. */
  stocked: boolean;
  /** The open list line it ticks off. */
  listLine?: CheckInListLine;
  /** What it records, as its row shows it until the server answers. */
  amount: StockAmount;
  input: ReceiptCheckInLineInput;
}

interface CheckInLineSource {
  line: Pick<ReceiptReviewLine, 'index' | 'printed' | 'discount'>;
  choice: ReceiptLineChoice;
  ids: CheckInLineIds;
  /** The open list line it ticks off. */
  listLine?: CheckInListLine;
  heldUnit: HeldUnit;
  /** What the API proposed for the line: its product, else only a suggestion. */
  proposed?: Pick<ReceiptCandidate, 'itemId' | 'method'> & {
    preselected: boolean;
  };
  /** The receipt's currency, which every amount of its check-in states. */
  currencyCode: string;
}

// A typed name is created, or matched, under the line's minted item id.
const itemOf = (
  choice: ReceiptLineChoice,
  { newItemId }: CheckInLineIds,
): PantryItemSourceInput | null => {
  if (choice.itemId) return { id: choice.itemId };
  const name = choice.itemName.trim();
  return name ? { inline: { id: newItemId, name } } : null;
};

/**
 * The unit an amount naming none lands in: its list line's, else the unit the
 * item's stack in the pantry is counted in.
 */
const landingUnit = (
  listLine: CheckInListLine | undefined,
  heldUnit: HeldUnit,
): UnitRefInput => {
  const unit = listLine?.unit ?? heldUnit;
  return unit ? { id: unit.id } : PIECE_REF;
};

// Sent at the version it was picked at, so one changed since is refused.
const filledPurchase = ({ id, seen }: PickedPurchase) => {
  const lock = openSeen(seen, id);
  return lock && { id, version: lock.version };
};

/**
 * Whether the API reads a line's amount off its own record, the receipt
 * printing none: the purchase it fills, else its list line. Stating the list's
 * amount would have it price each unit from a count nobody saw. A list line in
 * no unit takes the one package sold.
 */
const amountOnRecord = (
  choice: ReceiptLineChoice,
  listLine: CheckInListLine | undefined,
): boolean =>
  printsNoAmount(choice) && (!!choice.existingPurchase || !!listLine?.unit);

/**
 * The check-in's input for one confirmed line, or what it still needs. The
 * total is what was paid after the line's discounts, which it states apart, so
 * the API records the original price; a line its discount made free is paid 0.
 * A total the receipt left unread goes unstated: the API records an unknown
 * price, never zero.
 */
function checkInLineOf({
  line,
  choice,
  ids,
  listLine,
  heldUnit,
  proposed,
  currencyCode,
}: CheckInLineSource): CheckInLine {
  const item = itemOf(choice, ids);
  if (!item) return { needs: 'item' };
  const bought = receiptLineAmount(choice, listLine);
  if ('needs' in bought) return { needs: bought.needs };
  const { amount } = bought;
  const discount =
    line.discount !== undefined && toCents(line.discount) > 0
      ? line.discount
      : undefined;
  const { price, existingPurchase } = choice;
  if (price !== null && toCents(price) <= 0 && discount === undefined) {
    return { needs: 'price' };
  }
  const filled = existingPurchase
    ? filledPurchase(existingPurchase)
    : undefined;
  if (filled === null) return { needs: 'purchase' };
  return {
    amount,
    input: {
      purchaseId: ids.purchaseId,
      // A line that stocks nothing names no stack.
      ...(choice.notStocked
        ? { shouldAddToPantry: false }
        : { pantryItemId: ids.pantryItemId }),
      item,
      ...(amountOnRecord(choice, listLine)
        ? {}
        : {
            stockAmount: stockAmountInputOf(
              amount,
              landingUnit(listLine, heldUnit),
            ),
          }),
      ...(price === null
        ? {}
        : {
            totalPrice: currencyAmountInputOf({ amount: price, currencyCode }),
          }),
      ...(discount === undefined
        ? {}
        : {
            discount: currencyAmountInputOf({ amount: discount, currencyCode }),
          }),
      // The receipt for a purchase already stocked fills it in, and ticks no
      // list line: that purchase already did.
      ...(filled
        ? { existingPurchase: filled }
        : listLine
        ? { shoppingListItemId: listLine.id }
        : {}),
      rawText: line.printed,
      resolvedBy: proposed?.method ?? null,
      // Only a preselected product is accepted; a pick among suggestions is a
      // choice, which the API learns from.
      wasEdited: !proposed?.preselected || proposed.itemId !== choice.itemId,
    },
  };
}

/** A confirmed line ready to send, or what it still needs. */
export function checkInLineToSend(
  source: CheckInLineSource,
): { line: CheckInLineToSend } | { needs: CheckInLineNeed } {
  const built = checkInLineOf(source);
  if ('needs' in built) return built;
  const { input, amount } = built;
  const { line, choice, listLine } = source;
  return {
    line: {
      index: line.index,
      itemName: choice.itemName,
      stocked: input.shouldAddToPantry !== false,
      ...(listLine && input.shoppingListItemId ? { listLine } : {}),
      amount,
      input,
    },
  };
}
