import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  renderScreenOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { counted } from '#/test-utils/countedEvents';
import { translateIn } from '#i18n';
import { navigationRef } from '#services/NavigationService';
import { PermissionService } from '#services/permissions/PermissionService';
import { HapticService } from '#services/haptic/HapticService';
import type { BarcodeSource } from '#features/barcode/types';
import { BarcodeScannerScreen } from '../BarcodeScannerScreen';

const t = translateIn('barcode');

interface CameraProps {
  isActive?: boolean;
  torchMode?: 'on' | 'off';
  onStarted?: () => void;
  onStopped?: () => void;
}

/** The native camera: the props the screen last gave it, and its devices. */
const mockCamera: { props: CameraProps; devices: { position: string }[] } = {
  props: {},
  devices: [{ position: 'back' }],
};
/** The native code scanner: what the screen hands it to call on a read. */
const mockScanner: {
  onObjectsScanned?: (objects: { type: string; value: string }[]) => void;
} = {};
jest.mock('react-native-vision-camera', () => ({
  Camera: (props: CameraProps) => {
    mockCamera.props = props;
    return null;
  },
  useCameraDevices: () => mockCamera.devices,
  useObjectOutput: (options: {
    onObjectsScanned: (objects: { type: string; value: string }[]) => void;
  }) => {
    mockScanner.onObjectsScanned = options.onObjectsScanned;
    return {};
  },
}));

type PermissionStatus = Awaited<ReturnType<typeof PermissionService.check>>;

const SOURCE: BarcodeSource = 'pantry';

/**
 * The scanner, opened over the tabs from the pantry: its registration loads
 * it lazily, which Jest can't. What it reads opens in the barcode flow.
 */
const showScanner = (params: { source: BarcodeSource; pantryId?: string }) =>
  renderScreenOnDevice(
    BarcodeScannerScreen,
    { name: 'BarcodeScanner', params },
    { from: { name: 'Home' }, screens: { Barcode: standIn } },
  );

/** What the barcode flow opens for a read of `barcode`. */
const resultFor = (barcode: string) =>
  standInText('Barcode', {
    screen: 'SearchResults',
    params: { barcode, format: 'ean-13', source: SOURCE, pantryId: 'p-1' },
  });

/**
 * Opens the scanner with the camera permission `held`, focuses it, and, for a
 * permission not yet granted, waits for the ask once the screen settles.
 */
async function openScanner({
  held = 'granted',
  askAnswers = 'denied',
}: { held?: PermissionStatus; askAnswers?: PermissionStatus } = {}) {
  jest.spyOn(PermissionService, 'check').mockResolvedValue(held);
  const asked = new Promise<void>(resolve => {
    jest.spyOn(PermissionService, 'request').mockImplementation(async () => {
      resolve();
      return askAnswers;
    });
  });
  showScanner({ source: SOURCE, pantryId: 'p-1' });
  await act(async () => undefined);
  if (held !== 'granted' && held !== 'blocked') {
    // Outside `act`: the settle timer's render, which sends the ask, would wait
    // on a held scope.
    await asked;
    await act(async () => undefined);
  }
}

/** The camera reads an EAN-13 code. */
const scan = (value: string) => {
  act(() => {
    mockScanner.onObjectsScanned?.([{ type: 'ean-13', value }]);
  });
};

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  mockCamera.devices = [{ position: 'back' }];
  mockCamera.props = {};
});

describe('the camera permission', () => {
  it('is asked for once the screen settles, with no refusal said before', async () => {
    jest.spyOn(PermissionService, 'check').mockResolvedValue('denied');
    jest
      .spyOn(PermissionService, 'request')
      .mockImplementation(() => new Promise(() => undefined));
    showScanner({ source: SOURCE });
    await act(async () => undefined);

    expect(
      screen.queryByText(t('errors.cameraPermission')),
    ).not.toBeOnTheScreen();
    expect(PermissionService.request).not.toHaveBeenCalled();
  });

  it('offers to ask again once the ask was refused, and a way out', async () => {
    await openScanner({ held: 'denied' });

    expect(screen.getByText(t('errors.cameraPermission'))).toBeTruthy();
    expect(screen.getByText(t('labels.grantPermission'))).toBeTruthy();
    await userEvent.setup().press(screen.getByText(t('labels.cancel')));
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('sends a blocked camera to Settings without asking', async () => {
    const settings = jest
      .spyOn(PermissionService, 'openSettings')
      .mockResolvedValue(undefined);
    await openScanner({ held: 'blocked' });

    expect(PermissionService.request).not.toHaveBeenCalled();
    await userEvent.setup().press(screen.getByText(t('labels.openSettings')));
    expect(settings).toHaveBeenCalledTimes(1);
  });
});

describe('the scanner', () => {
  it('says so when the device has no camera', async () => {
    mockCamera.devices = [];
    await openScanner();

    expect(screen.getByText(t('errors.noCameraDevice'))).toBeTruthy();
  });

  it('wakes the camera on focus, and says it is scanning', async () => {
    await openScanner();

    expect(mockCamera.props.isActive).toBe(true);
    expect(screen.getByText(t('status.scanning'))).toBeTruthy();
  });

  it('opens what it reads, once, carrying where it was opened from', async () => {
    const felt = jest.spyOn(HapticService, 'success');
    await openScanner();

    scan('051500255162');
    scan('000000000000');

    expect(screen.getByText(resultFor('051500255162'))).toBeVisible();
    expect(screen.queryByText(resultFor('000000000000'))).toBeNull();
    expect(felt).toHaveBeenCalledTimes(1);
  });

  // A pack's QR is a website or a coupon, read before the bars beside it.
  it("passes over a pack's QR code and opens the retail barcode beside it", async () => {
    await openScanner();

    act(() => {
      mockScanner.onObjectsScanned?.([
        { type: 'qr', value: 'https://example.com/coupon' },
      ]);
    });
    expect(screen.getByText(t('status.scanning'))).toBeVisible();

    act(() => {
      mockScanner.onObjectsScanned?.([
        { type: 'qr', value: 'https://example.com/coupon' },
        { type: 'ean-13', value: '051500255162' },
      ]);
    });
    expect(screen.getByText(resultFor('051500255162'))).toBeVisible();
  });

  it('scans again once back from what it read', async () => {
    await openScanner();
    scan('051500255162');

    act(() => {
      navigationRef.goBack();
    });
    scan('000000000017');

    expect(screen.getByText(resultFor('000000000017'))).toBeVisible();
    expect(counted('barcode_scan_opened')).toEqual([{ source: SOURCE }]);
  });

  it('closes its whole flow, back to the screen it was opened over', async () => {
    jest.spyOn(PermissionService, 'check').mockResolvedValue('granted');
    // As the app's: the scanner opens its own stack.
    renderScreenOnDevice(
      createNativeStackNavigator({
        screens: { BarcodeScanner: BarcodeScannerScreen },
      }),
      {
        name: 'Barcode',
        params: { screen: 'BarcodeScanner', params: { source: SOURCE } },
      },
      { from: { name: 'Home' } },
    );
    await act(async () => undefined);

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('barcodeScanner.closeScanner')));

    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });
});

describe('the torch', () => {
  const flash = (on: boolean) =>
    screen.getByLabelText(
      on ? t('barcodeScanner.flashOff') : t('barcodeScanner.flashOn'),
    );

  it('commands nothing until the session starts, then what was pressed', async () => {
    await openScanner();

    await userEvent.setup().press(flash(false));
    expect(mockCamera.props.torchMode).toBeUndefined();
    act(() => {
      mockCamera.props.onStarted?.();
    });

    expect(mockCamera.props.torchMode).toBe('on');
  });

  it('turns off again', async () => {
    await openScanner();
    act(() => {
      mockCamera.props.onStarted?.();
    });
    const user = userEvent.setup();

    await user.press(flash(false));
    await user.press(flash(true));

    expect(mockCamera.props.torchMode).toBe('off');
  });

  it('is left dark once the session stops', async () => {
    await openScanner();
    act(() => {
      mockCamera.props.onStarted?.();
    });
    await userEvent.setup().press(flash(false));

    act(() => {
      mockCamera.props.onStopped?.();
      mockCamera.props.onStarted?.();
    });

    expect(mockCamera.props.torchMode).toBeUndefined();
  });
});
