/** The grocery barcodes the camera reads, under one name on both platforms. */
export type NormalizedBarcodeFormat = 'ean-13' | 'ean-8' | 'upc-a' | 'upc-e';

export interface ScannedBarcode {
  value: string;
  format: NormalizedBarcodeFormat;
}

/** How long the camera reads no barcode before a package counts as gone. */
export const PACKAGE_GONE_MS = 1500;

/** What the screen asks of the camera's barcode output, on either platform. */
export interface UseBarcodeOutputOptions {
  formats: NormalizedBarcodeFormat[];
  /** Every barcode of one reading; never called for a reading with none. */
  onBarcodesRead: (barcodes: readonly ScannedBarcode[]) => void;
  /** No barcode has been read for `PACKAGE_GONE_MS`. */
  onNothingRead?: () => void;
  onError?: (error: unknown) => void;
}
