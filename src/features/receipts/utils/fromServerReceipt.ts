import type { RECEIPT_LINE_KINDS } from '@muzhaqi16/receipt-rules';
import { firstNonBlank } from '#domain/firstNonBlank';
import type { UnitLabelSource } from '#utils/formatQuantity';
import type { Money } from '#domain/money';
import type { PrintedStore } from '../store/receiptDraftStore';
import type {
  ParsedLineKind,
  ParsedPackages,
  ParsedReceipt,
  ParsedReceiptLine,
} from './parsedReceipt';

/** What a line of a receipt is, as the API and the shared rules name it. */
type ApiLineKind = (typeof RECEIPT_LINE_KINDS)[number];

/** The shop a reading read, as printed. */
interface ApiMerchant {
  name: string | null;
  address?: string | null;
  storeNumber?: string | null;
}

interface ApiReceiptLine {
  text: string;
  kind: ApiLineKind;
  product: string | null;
  name: string | null;
  code: string | null;
  quantity: number | null;
  unit: string | null;
  // The phone's own reading names no measure unit.
  measureUnit?: UnitLabelSource | null;
  amount: Money | number | null;
  unitPrice: Money | number | null;
  appliesTo: number | null;
  packages?: {
    count: number;
    size: {
      quantity: number;
      unit: string;
      measureUnit?: UnitLabelSource | null;
    };
  } | null;
}

/**
 * A receipt in the API's shape: a server parse's, or the shared rules' reading
 * on the phone. The server states each amount in the receipt's currency; the
 * rules name it once, beside bare amounts.
 */
interface ApiReceipt {
  merchant: Pick<ApiMerchant, 'name'>;
  currency?: string | null;
  lines: readonly ApiReceiptLine[];
}

// OTHER includes a discount the API found was never taken off (a co-op's
// `Markdown:` under a price that already has it), and a weight or count line
// folded into its item: never subtracted.
const KIND_OF: Record<ApiLineKind, ParsedLineKind> = {
  ITEM: 'item',
  DISCOUNT: 'discount',
  TAX: 'tax',
  SUBTOTAL: 'subtotal',
  TOTAL: 'total',
  PAYMENT: 'payment',
  FEE: 'other',
  DEPOSIT: 'other',
  OTHER: 'other',
};

const packagesOf = ({
  count,
  size: { quantity, unit, measureUnit },
}: NonNullable<ApiReceiptLine['packages']>): ParsedPackages => ({
  count,
  size: { quantity, unit, ...(measureUnit ? { measureUnit } : {}) },
});

const amountOf = (figure: Money | number | null): number | null =>
  typeof figure === 'number' ? figure : figure?.amount ?? null;

const currencyOf = (figure: Money | number | null): string | null =>
  typeof figure === 'number' ? null : figure?.currencyCode ?? null;

const toLine = (line: ApiReceiptLine, index: number): ParsedReceiptLine => {
  const unitPrice = amountOf(line.unitPrice);
  const lineTotal = amountOf(line.amount);
  return {
    index,
    rawText: line.text,
    kind: KIND_OF[line.kind],
    ...(line.product ? { product: line.product } : {}),
    ...(line.name ? { name: line.name } : {}),
    ...(line.code ? { code: line.code } : {}),
    ...(line.quantity == null ? {} : { quantity: line.quantity }),
    ...(line.unit ? { unit: line.unit } : {}),
    ...(line.measureUnit ? { measureUnit: line.measureUnit } : {}),
    ...(unitPrice === null ? {} : { unitPrice }),
    ...(lineTotal === null ? {} : { lineTotal }),
    ...(line.appliesTo == null ? {} : { appliesToIndex: line.appliesTo }),
    ...(line.packages ? { packages: packagesOf(line.packages) } : {}),
  };
};

/** The API's reading, the server's or the rules' on the phone, in the shape the review reads. */
export function fromServerReceipt(receipt: ApiReceipt): ParsedReceipt {
  const lines = receipt.lines.map(toLine);
  const merchant = receipt.merchant.name?.trim();
  const currency = firstNonBlank(
    receipt.currency,
    ...receipt.lines.flatMap(line => [
      currencyOf(line.amount),
      currencyOf(line.unitPrice),
    ]),
  )?.trim();
  return {
    ...(merchant ? { merchant } : {}),
    ...(currency ? { currency } : {}),
    lines,
  };
}

/** The shop a reading read, the server's or the rules' on the phone, when it read a name. */
export function printedStoreOf({
  name,
  address,
  storeNumber,
}: ApiMerchant): PrintedStore | undefined {
  const named = firstNonBlank(name);
  if (!named) return undefined;
  const printedAddress = firstNonBlank(address);
  const printedNumber = firstNonBlank(storeNumber);
  return {
    name: named.trim(),
    ...(printedAddress ? { address: printedAddress } : {}),
    ...(printedNumber ? { storeNumber: printedNumber } : {}),
  };
}
