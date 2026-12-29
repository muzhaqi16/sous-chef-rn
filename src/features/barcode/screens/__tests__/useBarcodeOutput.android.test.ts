import { renderHook } from '@testing-library/react-native';
import { useBarcodeScannerOutput } from 'react-native-vision-camera-barcode-scanner';
import type { Barcode } from 'react-native-vision-camera-barcode-scanner';
import { PACKAGE_GONE_MS } from '#features/barcode/domain/scannedBarcode';
import { useBarcodeOutput } from '../useBarcodeOutput.android';

type Picture = Pick<Barcode, 'rawValue' | 'format'>[];

const CAN: Picture = [{ rawValue: '051500255162', format: 'ean-13' }];
const NOTHING: Picture = [];

/**
 * A camera whose pictures the test takes: ML Kit's scanner is the library
 * mocked for every test, and reports each one, with a barcode in it or none.
 * Jest resolves the iOS output, so the Android one is loaded by name.
 */
const aCamera = () => {
  const onBarcodesRead = jest.fn();
  const onNothingRead = jest.fn();
  renderHook(() =>
    useBarcodeOutput({
      formats: ['ean-13', 'upc-a'],
      onBarcodesRead,
      onNothingRead,
    }),
  );
  const [options] = jest.mocked(useBarcodeScannerOutput).mock.lastCall ?? [];
  if (!options) throw new Error('ML Kit was never asked for an output');
  return {
    onBarcodesRead,
    onNothingRead,
    takes: (picture: Picture) => options.onBarcodeScanned(picture as Barcode[]),
  };
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useBarcodeOutput on Android', () => {
  it('passes over a pack’s QR code and reads every retail barcode beside it', () => {
    const camera = aCamera();

    camera.takes([
      { rawValue: 'https://example.com/coupon', format: 'qr-code' },
      ...CAN,
      { rawValue: '012345678905', format: 'upc-a' },
    ]);

    expect(camera.onBarcodesRead.mock.calls).toEqual([
      [
        [
          { value: '051500255162', format: 'ean-13' },
          { value: '012345678905', format: 'upc-a' },
        ],
      ],
    ]);
  });

  it('reads nothing from a QR code alone', () => {
    const camera = aCamera();

    camera.takes([
      { rawValue: 'https://example.com/coupon', format: 'qr-code' },
    ]);

    expect(camera.onBarcodesRead).not.toHaveBeenCalled();
  });

  it('says the package has gone once pictures have shown none for long enough', () => {
    const camera = aCamera();

    camera.takes(CAN);
    camera.takes(NOTHING);
    jest.advanceTimersByTime(PACKAGE_GONE_MS - 1);
    camera.takes(NOTHING);
    expect(camera.onNothingRead).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    camera.takes(NOTHING);
    expect(camera.onNothingRead).toHaveBeenCalled();
  });

  // A phone too slow to take a picture has not seen the package leave.
  it('says nothing of a pause with no picture in it, nor of a short blur', () => {
    const camera = aCamera();

    camera.takes(CAN);
    jest.advanceTimersByTime(PACKAGE_GONE_MS * 2);
    camera.takes(NOTHING);
    jest.advanceTimersByTime(PACKAGE_GONE_MS - 1);
    camera.takes(CAN);
    camera.takes(NOTHING);

    expect(camera.onNothingRead).not.toHaveBeenCalled();
  });
});
