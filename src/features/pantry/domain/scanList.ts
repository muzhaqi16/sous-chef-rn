import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { UnitType } from '#domain/measure';

/** The product a barcode stands for: its item and, where known, its record. */
export interface ScannedProductRef {
  readonly itemId: string;
  readonly variationId: string | null;
}

export interface ListedBarcode {
  readonly value: string;
  /** As the scanner names it; empty lets the lookup detect it. */
  readonly format: string;
  /** `'unknown'` where nobody knows it; absent while no answer has come. */
  readonly answer?: ScannedProductRef | 'unknown';
}

/** An amount the person stated in place of the packages' own. */
export interface ListedAmount {
  readonly quantity: number;
  /** What one more package adds to it. */
  readonly perPackage: number;
  readonly unitId: string;
  readonly unitText: string;
  readonly unitType: UnitType | null;
}

/** What one package holds, as the person typed it. */
export interface ListedSize {
  readonly input: string;
  readonly unitId: string | null;
  readonly unitText: string;
  readonly unitType: UnitType | null;
}

/** Why the server would not take a row, as the person is told it. */
export interface ListedRefusal {
  readonly reason: string;
  /** The input it was refused on, where it named one. */
  readonly field?: string;
}

/** What the person changed on a row. Each is left out while it is untouched. */
export interface ListedChoices {
  readonly amount?: ListedAmount;
  readonly size?: ListedSize;
  /** The date on the label, as a date key. */
  readonly expiresOn?: string;
  /** Where this product goes, over the list's own answer. */
  readonly storageState?: StorageState;
  /** The name of a product nobody knows, and the id its new item takes. */
  readonly typed?: { readonly name: string; readonly itemId: string };
}

/** One product of a list: the packages scanned of it, counted. */
export interface ListedProduct extends ListedChoices {
  /** The id its stock is added under, so a row sent twice is added once. */
  readonly id: string;
  readonly barcodes: readonly ListedBarcode[];
  readonly count: number;
  /** Its count, amount, size or place is not as the app had filled it in. */
  readonly isCorrected?: true;
  readonly refusal?: ListedRefusal;
  /** Saved, and kept only until the server has answered. */
  readonly isSent?: true;
}

/** The packages scanned for one pantry and not saved yet, in the order scanned. */
export interface ScanList {
  readonly rows: readonly ListedProduct[];
  /** Where every product goes; null puts each where it is usually kept. */
  readonly storageState: StorageState | null;
  /** The barcode read last. */
  readonly lastRead: string | null;
}

export const EMPTY_SCAN_LIST: ScanList = {
  rows: [],
  storageState: null,
  lastRead: null,
};

const holds = (row: ListedProduct, value: string): boolean =>
  row.barcodes.some(barcode => barcode.value === value);

/** The row a barcode is counted on; one already saved starts another. */
export const rowOfBarcode = (
  { rows }: ScanList,
  value: string | null,
): ListedProduct | undefined =>
  value === null
    ? undefined
    : rows.find(row => !row.isSent && holds(row, value));

const changeRow = (
  list: ScanList,
  id: string,
  change: (row: ListedProduct) => ListedProduct,
): ScanList => ({
  ...list,
  rows: list.rows.map(row => (row.id === id ? change(row) : row)),
});

/** A row of `count` packages: a stated amount moves by what each one adds. */
const withCount = (row: ListedProduct, count: number): ListedProduct => {
  const next = Math.max(1, Math.round(count));
  if (!row.amount) return { ...row, count: next };
  const { perPackage } = row.amount;
  const quantity = row.amount.quantity + (next - row.count) * perPackage;
  return {
    ...row,
    count: next,
    amount: {
      ...row.amount,
      quantity: quantity > 0 ? quantity : next * perPackage,
    },
  };
};

/** The count as the person sets it. */
export const setCount = (list: ScanList, id: string, count: number): ScanList =>
  changeRow(list, id, row => ({
    ...withCount(row, count),
    isCorrected: true,
  }));

/** One more package read: its product's count goes up, or a row starts. */
export function addPackage(
  list: ScanList,
  { value, format }: Pick<ListedBarcode, 'value' | 'format'>,
  newId: string,
): ScanList {
  const row = rowOfBarcode(list, value);
  const added = row
    ? changeRow(list, row.id, each => withCount(each, each.count + 1))
    : {
        ...list,
        rows: [
          ...list.rows,
          { id: newId, barcodes: [{ value, format }], count: 1 },
        ],
      };
  return { ...added, lastRead: value };
}

const recordOf = ({ answer }: ListedBarcode): string | null =>
  answer && answer !== 'unknown' ? answer.variationId : null;

/**
 * What a lookup answered for a barcode. Two barcodes of one product record are
 * one product, so their rows become the first one and the counts add up.
 */
export function answerBarcode(
  list: ScanList,
  value: string,
  answer: NonNullable<ListedBarcode['answer']>,
): ScanList {
  const answered: ScanList = {
    ...list,
    rows: list.rows.map(row =>
      row.isSent || !holds(row, value)
        ? row
        : {
            ...row,
            barcodes: row.barcodes.map(barcode =>
              barcode.value === value ? { ...barcode, answer } : barcode,
            ),
          },
    ),
  };
  const record = answer === 'unknown' ? null : answer.variationId;
  if (!record) return answered;
  const [first, ...repeats] = answered.rows.filter(
    row =>
      !row.isSent && row.barcodes.some(barcode => recordOf(barcode) === record),
  );
  if (!first || repeats.length === 0) return answered;
  // The first row's choices stand; what only a later one stated joins them.
  const joined = repeats.reduce<ListedProduct>((row, repeat) => {
    const count = row.count + repeat.count;
    return {
      ...withCount(repeat, count),
      ...withCount(row, count),
      barcodes: [...row.barcodes, ...repeat.barcodes],
    };
  }, first);
  return {
    ...answered,
    rows: answered.rows.flatMap(row => {
      if (row.id === first.id) return [joined];
      return repeats.includes(row) ? [] : [row];
    }),
  };
}

/** The person's changes to a row; what they leave out goes back to its own. */
export const chooseFor = (
  list: ScanList,
  id: string,
  count: number,
  choices: ListedChoices,
): ScanList =>
  changeRow(list, id, row => {
    const isChanged =
      count !== row.count ||
      !!choices.amount ||
      !!choices.size ||
      !!choices.storageState;
    return {
      ...choices,
      id,
      barcodes: row.barcodes,
      count: Math.max(1, count),
      ...((row.isCorrected ?? isChanged) && { isCorrected: true }),
    };
  });

export const withoutRow = (list: ScanList, id: string): ScanList => ({
  ...list,
  rows: list.rows.filter(row => row.id !== id),
});

/**
 * Puts a row back where it stood in `before`; its barcode may have been read
 * again since.
 */
export function withRowBack(
  list: ScanList,
  row: ListedProduct,
  before: ScanList,
): ScanList {
  const again = list.rows.find(
    each =>
      !each.isSent && row.barcodes.some(({ value }) => holds(each, value)),
  );
  if (again) {
    return changeRow(list, again.id, each =>
      withCount(each, each.count + row.count),
    );
  }
  const at = before.rows.findIndex(({ id }) => id === row.id);
  return {
    // Taken out last, it took the list's place and its last reading with it.
    ...(list.rows.every(({ isSent }) => isSent) ? before : list),
    rows: [...list.rows.slice(0, at), row, ...list.rows.slice(at)],
  };
}

/** A saved row keeps where it went, so one that comes back says the same. */
export const markSent = (list: ScanList, id: string): ScanList =>
  changeRow(list, id, ({ refusal: _told, ...row }) => ({
    ...row,
    ...(row.storageState || !list.storageState
      ? {}
      : { storageState: list.storageState }),
    isSent: true,
  }));

/** A row the server refused is the person's to correct again. */
export function markRefused(
  list: ScanList,
  { isSent: _sent, ...row }: ListedProduct,
  refusal: ListedRefusal,
): ScanList {
  const refused: ListedProduct = { ...row, refusal };
  return list.rows.some(({ id }) => id === row.id)
    ? changeRow(list, row.id, () => refused)
    : { ...list, rows: [...list.rows, refused] };
}

/**
 * Lets go of the saved rows the server has answered: neither waiting to be sent
 * nor refused.
 */
export const withoutLanded = (
  list: ScanList,
  isOpen: (id: string) => boolean,
): ScanList => ({
  ...list,
  rows: list.rows.filter(row => !row.isSent || isOpen(row.id)),
});

/**
 * With every product saved or let go, the next one scanned starts a new list:
 * the place chosen was for the old one.
 */
export const startedAfresh = (list: ScanList): ScanList =>
  list.rows.every(row => row.isSent)
    ? { ...EMPTY_SCAN_LIST, rows: list.rows }
    : list;

/** Whether a barcode of the list has no answer yet. */
export const isWaitingFor = ({ rows }: ScanList, value: string): boolean =>
  rows.some(
    row =>
      !row.isSent &&
      row.barcodes.some(barcode => barcode.value === value && !barcode.answer),
  );

/** How many products a list holds, and how many packages they are. */
export const scanTotals = (rows: readonly ListedProduct[]) => ({
  products: rows.length,
  packages: rows.reduce((sum, row) => sum + row.count, 0),
});

/** The product a row stands for, once one of its barcodes is known. */
export const productRefOf = (row: ListedProduct): ScannedProductRef | null => {
  for (const { answer } of row.barcodes) {
    if (answer && answer !== 'unknown') return answer;
  }
  return null;
};

/** Nobody knows any of the row's barcodes, so only a name can save it. */
export const needsName = (row: ListedProduct): boolean =>
  !row.typed && row.barcodes.every(barcode => barcode.answer === 'unknown');

/** The row can be saved: its product is known, or the person named it. */
export const isNamed = (row: ListedProduct): boolean =>
  !!row.typed || productRefOf(row) !== null;
