import type { UnitType } from '#domain/measure';
import { resolveIntakeDraft, type IntakeFacts } from '#domain/intakeDraft';
import {
  boughtQuantity,
  type LinePurchase,
} from '#entities/shoppingList/domain/listLine';
import type { ReceiptLineChoice } from '../store/receiptDraftStore';

/** The open list line a receipt line ticks off. */
export interface ListLineAmount {
  quantity: number | null;
  purchaseInfo: Pick<LinePurchase, 'purchasedQuantity'>;
  unit: { id: string; type: UnitType } | null;
}

type PrintedAmount = Pick<
  ReceiptLineChoice,
  'quantity' | 'unitId' | 'unitText' | 'packageSize'
>;

/** Whether a line says nothing of how much was bought: one, of no unit or size. */
export const printsNoAmount = ({
  quantity,
  unitId,
  unitText,
  packageSize,
}: PrintedAmount): boolean =>
  quantity === 1 && unitId === null && unitText === '' && !packageSize;

/** An amount as the intake rules state one. */
type StatedAmount = NonNullable<
  ReturnType<typeof resolveIntakeDraft>['amount']
>;

/**
 * What a receipt line bought: the amount to send, `fromList` when the receipt
 * printed only a count and the list line supplied the amount, or what the user
 * is still asked: `amount` is how much a count against the list line bought.
 */
export type ReceiptLineAmount =
  | { amount: StatedAmount; fromList: boolean }
  | { needs: 'unit' | 'amount' | 'quantity' | 'sizeUnit' };

/**
 * What a receipt line bought, as stated; the API does the package arithmetic.
 * A stated size wins over the list; a typed unit is the list line's; a unitless
 * count is that many as sold, contents unknown (a bag of avocados is no piece).
 * Against a list line in a unit, one bought, or a count equal to the list's, is
 * in that unit; any other count is packages, which a counted line asks about.
 */
export function receiptLineAmount(
  choice: PrintedAmount,
  listLine: ListLineAmount | undefined,
): ReceiptLineAmount {
  const { quantity, unitId, unitText, packageSize } = choice;
  const stated = (facts: IntakeFacts, fromList = false): ReceiptLineAmount => {
    const { amount, unresolved } = resolveIntakeDraft({ purchased: facts });
    if (amount) return { amount, fromList };
    return { needs: unresolved.includes('unit') ? 'unit' : 'quantity' };
  };
  if (packageSize) {
    if (!packageSize.unitId) return { needs: 'sizeUnit' };
    if (unitId === null && unitText !== '') return { needs: 'unit' };
    return stated({
      quantity,
      unitId,
      intent: 'packages',
      packageSize: {
        netWeight: packageSize.quantity,
        netWeightUnitId: packageSize.unitId,
      },
    });
  }
  if (unitId !== null || unitText !== '') {
    const resolved = unitId ?? listLine?.unit?.id;
    return resolved
      ? stated({ quantity, unitId: resolved, intent: 'measured' })
      : { needs: 'unit' };
  }
  if (!Number.isInteger(quantity)) return { needs: 'unit' };
  const unit = listLine?.unit;
  if (!unit) return stated({ quantity, intent: 'packages' });
  const listed = boughtQuantity(
    listLine.purchaseInfo.purchasedQuantity,
    listLine.quantity,
  );
  const counted = unit.type === 'COUNT';
  if (printsNoAmount(choice) || (counted && quantity === listed)) {
    return stated(
      { quantity: listed, unitId: unit.id, intent: 'measured' },
      true,
    );
  }
  return counted
    ? { needs: 'amount' }
    : stated({ quantity, intent: 'packages' });
}
