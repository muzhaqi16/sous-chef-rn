import type { ScannedBarcode } from './scannedBarcode';

/**
 * A stretch in which the camera keeps reading barcodes, over once it has read
 * none for a moment. A package held still, blurred for an instant or beside
 * another counts once in it.
 */
export interface ScanPass {
  readonly counted: ReadonlySet<string>;
  /** The reading before this one: a barcode counts once two in a row agree. */
  readonly lastRead: ReadonlySet<string>;
}

export const NEW_PASS: ScanPass = { counted: new Set(), lastRead: new Set() };

/** The pass after one more reading, and the barcodes that reading counts. */
export function readInPass(
  pass: ScanPass,
  barcodes: readonly ScannedBarcode[],
): { pass: ScanPass; counts: readonly ScannedBarcode[] } {
  const read = new Set(barcodes.map(barcode => barcode.value));
  const counts = [...read].flatMap(value => {
    if (pass.counted.has(value) || !pass.lastRead.has(value)) return [];
    return barcodes.find(barcode => barcode.value === value) ?? [];
  });
  return {
    pass: {
      counted: new Set([
        ...pass.counted,
        ...counts.map(barcode => barcode.value),
      ]),
      lastRead: read,
    },
    counts,
  };
}
