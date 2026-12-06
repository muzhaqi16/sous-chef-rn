import { ReceiptLineKind } from '#graphql/generated/schemaTypes';
import type { ReceiptParseReadersFragment } from '#graphql/readers/receiptParseReaders.generated';
import { firstNonBlank } from '#utils/firstNonBlank';
import type { Money } from '#domain/money';
import type { PrintedStore } from '../store/receiptDraftStore';
import type {
  ParsedLineKind,
  ParsedPackages,
  ParsedReceipt,
  ParsedReceiptLine,
} from './parsedReceipt';

type ServerReceipt = NonNullable<ReceiptParseReadersFragment['receipt']>;
type ServerReceiptLine = ServerReceipt['lines'][number];

/**
 * A receipt in the API's shape: a server parse's, or the shared rules' reading
 * on the phone, whose kinds are the enum's values as plain strings. The server
 * states each amount in the receipt's currency; the rules name it once, beside
 * bare amounts.
 */
interface ApiReceipt {
  merchant: Pick<ServerReceipt['merchant'], 'name'>;
  currency?: string | null;
  lines: readonly (Omit<
    ServerReceiptLine,
    '__typename' | 'kind' | 'measureUnit' | 'packages' | 'amount' | 'unitPrice'
  > & {
    kind: `${ReceiptLineKind}`;
    amount: Money | number | null;
    unitPrice: Money | number | null;
    // The phone's own reading names no measure unit.
    measureUnit?: ServerReceiptLine['measureUnit'];
    packages: {
      count: number;
      size: Omit<ServerPackSize, '__typename' | 'measureUnit'> & {
        measureUnit?: ServerPackSize['measureUnit'];
      };
    } | null;
  })[];
}
type ApiReceiptLine = ApiReceipt['lines'][number];
type ServerPackSize = NonNullable<ServerReceiptLine['packages']>['size'];

// OTHER includes a discount the API found was never taken off (a co-op's
// `Markdown:` under a price that already has it), and a weight or count line
// folded into its item: never subtracted.
const KIND_OF: Record<`${ReceiptLineKind}`, ParsedLineKind> = {
  [ReceiptLineKind.Item]: 'item',
  [ReceiptLineKind.Discount]: 'discount',
  [ReceiptLineKind.Tax]: 'tax',
  [ReceiptLineKind.Subtotal]: 'subtotal',
  [ReceiptLineKind.Total]: 'total',
  [ReceiptLineKind.Payment]: 'payment',
  [ReceiptLineKind.Fee]: 'other',
  [ReceiptLineKind.Deposit]: 'other',
  [ReceiptLineKind.Other]: 'other',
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
}: Pick<ServerReceipt['merchant'], 'name' | 'address' | 'storeNumber'>):
  | PrintedStore
  | undefined {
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
