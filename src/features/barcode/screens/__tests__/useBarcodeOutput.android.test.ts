import { renderHook } from '@testing-library/react-native';
import { useBarcodeScannerOutput } from 'react-native-vision-camera-barcode-scanner';
import type { Barcode } from 'react-native-vision-camera-barcode-scanner';
import { useBarcodeOutput } from '../useBarcodeOutput.android';
import type { ScannedBarcode } from '../useBarcodeOutput.android';

// Jest resolves the iOS output, so the Android one is loaded by name; ML Kit's
// scanner is the library mocked for every test.
const scannerOptions = () => {
  const [options] = jest.mocked(useBarcodeScannerOutput).mock.lastCall ?? [];
  if (!options) throw new Error('ML Kit was never asked for an output');
  return options;
};

const read = (...barcodes: Pick<Barcode, 'rawValue' | 'format'>[]) => {
  const onBarcodeScanned = jest.fn<void, [ScannedBarcode]>();
  renderHook(() =>
    useBarcodeOutput({ formats: ['ean-13', 'upc-a'], onBarcodeScanned }),
  );
  scannerOptions().onBarcodeScanned(barcodes as Barcode[]);
  return onBarcodeScanned;
};

describe('useBarcodeOutput on Android', () => {
  it('passes over a pack’s QR code and reads the retail barcode beside it', () => {
    const scanned = read(
      { rawValue: 'https://example.com/coupon', format: 'qr-code' },
      { rawValue: '051500255162', format: 'ean-13' },
    );

    expect(scanned.mock.calls).toEqual([
      [{ value: '051500255162', format: 'ean-13' }],
    ]);
  });

  it('reads nothing from a QR code alone', () => {
    const scanned = read({
      rawValue: 'https://example.com/coupon',
      format: 'qr-code',
    });

    expect(scanned).not.toHaveBeenCalled();
  });
});
