import { useRef } from 'react';
import { useBarcodeScannerOutput as useMLKitBarcodeOutput } from 'react-native-vision-camera-barcode-scanner';
import type { BarcodeFormat } from 'react-native-vision-camera-barcode-scanner';
import {
  PACKAGE_GONE_MS,
  type NormalizedBarcodeFormat,
  type ScannedBarcode,
  type UseBarcodeOutputOptions,
} from '#features/barcode/domain/scannedBarcode';

const noopOnError = () => {};

const fromMLKitFormat = (
  format: BarcodeFormat,
): NormalizedBarcodeFormat | null => {
  switch (format) {
    case 'ean-13':
    case 'ean-8':
    case 'upc-a':
    case 'upc-e':
      return format;
    case 'unknown':
    case 'qr-code':
    case 'code-128':
    case 'code-39':
    case 'code-93':
    case 'codabar':
    case 'data-matrix':
    case 'itf':
    case 'pdf-417':
    case 'aztec':
      return null;
  }
};

export function useBarcodeOutput(options: UseBarcodeOutputOptions) {
  // When the readings with no barcode began. ML Kit reports every picture, so
  // two of them this far apart say a package has left, where a clock alone
  // would also say so of a phone too slow to read.
  const emptySince = useRef<number | null>(null);
  return useMLKitBarcodeOutput({
    barcodeFormats: options.formats,
    onBarcodeScanned: read => {
      const barcodes = read.flatMap<ScannedBarcode>(barcode => {
        const format = fromMLKitFormat(barcode.format);
        return barcode.rawValue && format
          ? [{ value: barcode.rawValue, format }]
          : [];
      });
      if (barcodes.length > 0) {
        emptySince.current = null;
        options.onBarcodesRead(barcodes);
        return;
      }
      const now = Date.now();
      const since = emptySince.current ?? now;
      emptySince.current = since;
      if (now - since >= PACKAGE_GONE_MS) {
        options.onNothingRead?.();
      }
    },
    onError: options.onError ?? noopOnError,
  });
}
