import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { CameraDevice, CameraProps } from 'react-native-vision-camera';
import { aPantry } from '#/test-utils/builders/pantry';
import {
  renderScreenOnDevice,
  type EdgeServer,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { counted } from '#/test-utils/countedEvents';
import { kitTestIDs } from '#components/testIDs';
import { PACKAGE_GONE_MS } from '#features/barcode/domain/scannedBarcode';
import { ItemByLookupDocument } from '#features/barcode/hooks/useSearchResults.generated';
import { barcodeTestIDs } from '#features/barcode/testIDs';
import { useScanListStore } from '#features/pantry/store/scanListStore';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { motion } from '#theme/motion';
import {
  aKitchen,
  anApiKnowing,
  codesLookedUp,
  JAM_CODE,
  PANTRY_ID,
  SIX_PACK,
  TOMATO_CODE,
  TOMATOES,
} from '../../__tests__/helpers/scannedShelf';
import { navigationRef } from '#services/NavigationService';
import { PermissionService } from '#services/permissions/PermissionService';
import { HapticService } from '#services/haptic/HapticService';
import type { BarcodeSource } from '#features/barcode/types';
import { BarcodeScannerScreen } from '../BarcodeScannerScreen';

const t = translateIn('barcode');

type Device = Pick<CameraDevice, 'position' | 'hasTorch'>;
const BACK_CAMERA: Device = { position: 'back', hasTorch: true };

/** The native camera: the props the screen last gave it, and its devices. */
const mockCamera: { props: Partial<CameraProps>; devices: Device[] } = {
  props: {},
  devices: [],
};
/** The native code scanner: what the screen hands it to call on a read. */
const mockScanner: {
  onObjectsScanned?: (objects: { type: string; value: string }[]) => void;
} = {};
jest.mock('react-native-vision-camera', () => ({
  Camera: (props: Partial<CameraProps>) => {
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

interface Opened {
  source: BarcodeSource;
  pantryId?: string;
  shoppingListId?: string;
}

/** Opened from a shopping list, where the first barcode read opens its card. */
const FROM_LIST: Opened = { source: 'shoppingList', shoppingListId: 'list-1' };

/**
 * The scanner, opened over the tabs: its registration loads it lazily, which
 * Jest can't. What it reads opens in the barcode flow.
 */
const showScanner = (
  params: Opened,
  { server, seed }: { server?: EdgeServer; seed?: readonly Seed[] } = {},
) =>
  renderScreenOnDevice(
    BarcodeScannerScreen,
    { name: 'BarcodeScanner', params },
    {
      from: { name: 'Home' },
      screens: { Barcode: standIn },
      seed,
      link: server?.link,
    },
  );

/** What the barcode flow opens for a read of `barcode`. */
const resultFor = (barcode: string, format = 'ean-13') =>
  standInText('Barcode', {
    screen: 'SearchResults',
    params: { barcode, format, ...FROM_LIST },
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
  showScanner(FROM_LIST);
  await act(async () => undefined);
  if (held !== 'granted' && held !== 'blocked') {
    // Outside `act`: the settle timer's render, which sends the ask, would wait
    // on a held scope.
    await asked;
    await act(async () => undefined);
  }
}

/** One picture the camera takes, with these EAN-13 codes in it. */
const scan = (...values: string[]) => {
  act(() => {
    mockScanner.onObjectsScanned?.(
      values.map(value => ({ type: 'ean-13', value })),
    );
  });
};

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  mockCamera.devices = [BACK_CAMERA];
  mockCamera.props = {};
});

describe('the camera permission', () => {
  it('is asked for once the screen settles, with no refusal said before', async () => {
    jest.spyOn(PermissionService, 'check').mockResolvedValue('denied');
    jest
      .spyOn(PermissionService, 'request')
      .mockImplementation(() => new Promise(() => undefined));
    showScanner(FROM_LIST);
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

  it.each([
    { type: 'ean-13', value: '0051500255162', format: 'upc-a' },
    { type: 'ean-8', value: '00684965', format: 'ean-8' },
    { type: 'upc-e', value: '01234565', format: 'upc-e' },
  ] as const)(
    'opens a $format barcode as what it is',
    async ({ type, value, format }) => {
      await openScanner();

      act(() => {
        mockScanner.onObjectsScanned?.([{ type, value }]);
      });

      expect(screen.getByText(resultFor(value, format))).toBeVisible();
    },
  );

  it('scans again once back from what it read', async () => {
    await openScanner();
    scan('051500255162');

    act(() => {
      navigationRef.goBack();
    });
    scan('000000000017');

    expect(screen.getByText(resultFor('000000000017'))).toBeVisible();
    expect(counted('barcode_scan_opened')).toEqual([
      { source: FROM_LIST.source },
    ]);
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
        params: { screen: 'BarcodeScanner', params: FROM_LIST },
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

  it('is off, and says why, on a camera with no light, which still scans', async () => {
    mockCamera.devices = [{ ...BACK_CAMERA, hasTorch: false }];
    await openScanner();
    act(() => {
      mockCamera.props.onStarted?.();
    });

    const button = screen.getByRole('button', {
      name: new RegExp(t('barcodeScanner.noFlash')),
    });
    expect(button).toBeDisabled();
    await userEvent.setup().press(button);
    expect(mockCamera.props.torchMode).toBeUndefined();

    scan('051500255162');
    expect(screen.getByText(resultFor('051500255162'))).toBeVisible();
  });
});

describe('packages scanned for a pantry', () => {
  /** Opens the camera for a pantry over `server`, its permission granted. */
  const scanForPantry = async ({
    server = anApiKnowing({ [TOMATO_CODE]: TOMATOES }),
    pantryId = PANTRY_ID,
    seed = aKitchen(),
  }: {
    server?: EdgeServer;
    pantryId?: string | null;
    seed?: readonly Seed[];
  } = {}) => {
    jest.spyOn(PermissionService, 'check').mockResolvedValue('granted');
    const view = showScanner(
      { source: 'pantry', ...(pantryId && { pantryId }) },
      { server, seed },
    );
    await act(async () => undefined);
    return { ...view, server };
  };

  /**
   * The camera takes these pictures in turn, each with the codes in it, then
   * reads nothing for long enough that what it saw has gone.
   */
  const passes = async (...pictures: string[][]) => {
    jest.useFakeTimers();
    pictures.forEach(codes => scan(...codes));
    act(() => jest.advanceTimersByTime(PACKAGE_GONE_MS));
    jest.useRealTimers();
    await act(async () => undefined);
  };
  /** A package held in front of the camera. */
  const held = (code: string) => passes([code], [code], [code]);

  const totals = (products: number, packages: number) =>
    t('scanList.totals', {
      products: t('scanList.products', { count: products }),
      packages: t('scanList.packages', { count: packages }),
    });
  const countOf = (name: string): unknown =>
    screen.getByLabelText(
      translateIn('common')('a11y.valueSuffix', {
        label: t('scanList.packagesOf', { name }),
      }),
    ).props.value;

  beforeEach(() => {
    useStore.setState({ isOnline: true, apiReachable: true });
  });

  it.each<[string, string[][], [number, number]]>([
    ['one held still, once', [['1'], ['1'], ['1'], ['1']], [1, 1]],
    ['none for a code only one picture shows', [['9'], ['1'], ['1']], [1, 1]],
    [
      'two side by side once each, as the reading jumps between them',
      [['1'], ['1'], ['2'], ['2'], ['1'], ['1', '2'], ['2']],
      [2, 2],
    ],
  ])('counts %s', async (_what, pictures, [products, packages]) => {
    await scanForPantry({
      server: anApiKnowing({}).holds(ItemByLookupDocument),
    });

    await passes(...pictures);

    expect(screen.getByText(totals(products, packages))).toBeVisible();
  });

  it('counts the same one again after a moment with nothing, looking it up once', async () => {
    const { server } = await scanForPantry();

    await held(TOMATO_CODE);
    await held(TOMATO_CODE);
    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);

    expect(screen.getByText('Tomatoes')).toBeVisible();
    expect(countOf('Tomatoes')).toBe('3');
    expect(screen.getByText(totals(1, 3))).toBeVisible();
    expect(codesLookedUp(server)).toEqual([TOMATO_CODE]);
    expect(counted('barcode_scanned')).toEqual([
      { source: 'pantry', result: 'matched' },
    ]);
  });

  it('counts two barcodes of one product as one product', async () => {
    const { server } = await scanForPantry({
      server: anApiKnowing({ [TOMATO_CODE]: TOMATOES, '2': TOMATOES }),
    });

    await held(TOMATO_CODE);
    await held('2');
    await server.answered(ItemByLookupDocument, 2);

    expect(countOf('Tomatoes')).toBe('2');
    expect(screen.getByText(totals(1, 2))).toBeVisible();
  });

  it('keeps two sizes of one product apart', async () => {
    const { server } = await scanForPantry({
      server: anApiKnowing({
        [TOMATO_CODE]: TOMATOES,
        '2': {
          ...TOMATOES,
          record: { id: 'record-tomatoes-800' },
          packageSize: { value: 800, unit: 'g' },
        },
      }),
    });

    await held(TOMATO_CODE);
    await held('2');
    await server.answered(ItemByLookupDocument, 2);

    expect(screen.getByText('800 g')).toBeVisible();
    expect(screen.getByText(totals(2, 2))).toBeVisible();
  });

  it('says the camera needs the full screen while the system withholds it, and goes on after', async () => {
    const { server } = await scanForPantry();
    const needsFullScreen = () =>
      screen.queryByText(t('barcodeScanner.needsFullScreen.title'));
    const interrupt = () =>
      act(() => {
        mockCamera.props.onInterruptionStarted?.(
          'video-device-not-available-with-multiple-foreground-apps',
        );
      });

    interrupt();
    expect(needsFullScreen()).toBeVisible();
    expect(screen.queryByText(t('status.scanning'))).toBeNull();
    act(() => mockCamera.props.onInterruptionEnded?.());
    expect(needsFullScreen()).toBeNull();

    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);
    interrupt();
    expect(needsFullScreen()).toBeVisible();
    expect(countOf('Tomatoes')).toBe('1');

    act(() => mockCamera.props.onInterruptionEnded?.());
    await held(TOMATO_CODE);
    expect(needsFullScreen()).toBeNull();
    expect(countOf('Tomatoes')).toBe('2');
  });

  it('says what packs of several hold', async () => {
    const { server } = await scanForPantry({
      server: anApiKnowing({ [TOMATO_CODE]: SIX_PACK }),
    });

    await held(TOMATO_CODE);
    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);

    expect(
      screen.getByText(
        t('barcode.amount.ofSize', { amount: '12 cans', size: '250 ml' }),
      ),
    ).toBeVisible();
    expect(countOf('Sparkling water')).toBe('2');
  });

  it('takes a mistake out at the camera, and puts it back', async () => {
    const { server } = await scanForPantry();
    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);

    await userEvent
      .setup()
      .press(
        screen.getByLabelText(t('scanList.takeOut', { name: 'Tomatoes' })),
      );
    expect(screen.queryByText('Tomatoes')).toBeNull();
    expect(screen.getByText(t('status.scanning'))).toBeVisible();

    const [message, options] =
      jest.mocked(toastService.success).mock.lastCall ?? [];
    expect(message).toBe(t('scanList.takenOut', { name: 'Tomatoes' }));
    act(() => options?.action?.onPress());
    expect(screen.getByText('Tomatoes')).toBeVisible();
  });

  it('says a barcode nobody knows needs a name, and is felt as different', async () => {
    const known = jest.spyOn(HapticService, 'success');
    const warned = jest.spyOn(HapticService, 'warning');
    const { server } = await scanForPantry({ server: anApiKnowing({}) });

    await held(JAM_CODE);
    await server.answered(ItemByLookupDocument, 2);

    expect(screen.getByText(JAM_CODE)).toBeVisible();
    expect(screen.getByText(t('scanList.needsName'))).toBeVisible();
    expect(warned).toHaveBeenCalledTimes(1);

    await held(JAM_CODE);
    expect(countOf(JAM_CODE)).toBe('2');
    expect(known).toHaveBeenCalledTimes(1);
    expect(warned).toHaveBeenCalledTimes(2);
  });

  // Vibration may be off: the row says it too.
  it('lights the row at each package, and lets it go dark', async () => {
    const { server } = await scanForPantry();
    const tint = () => screen.getByTestId(kitTestIDs.rowCardTint);

    jest.useFakeTimers();
    scan(TOMATO_CODE);
    scan(TOMATO_CODE);
    expect(tint()).toHaveStyle({ opacity: 1 });
    act(() => jest.advanceTimersByTime(motion.timing.SLOW));
    expect(tint()).toHaveStyle({ opacity: 0 });
    jest.useRealTimers();
    await server.answered(ItemByLookupDocument);
  });

  it('tells a screen reader the product and its count, never a bare code', async () => {
    const told = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockReturnValue(undefined);
    const { server } = await scanForPantry();

    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);
    await held(TOMATO_CODE);

    expect(told.mock.calls).toEqual([
      [t('scanList.nameAndCount', { name: 'Tomatoes', number: 1 })],
      [t('scanList.nameAndCount', { name: 'Tomatoes', number: 2 })],
    ]);
  });

  it('reopens on the list with its changed count, each pantry on its own', async () => {
    const { server, unmount } = await scanForPantry();
    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);
    fireEvent.changeText(screen.getByDisplayValue('1'), '5');
    unmount();
    await useScanListStore.persist.rehydrate();

    // With no pantry named, the one selected.
    const again = await scanForPantry({ pantryId: null });
    await again.server.answered(ItemByLookupDocument);
    expect(countOf('Tomatoes')).toBe('5');
    expect(screen.getByText(totals(1, 5))).toBeVisible();
    again.unmount();

    await scanForPantry({
      pantryId: 'p-2',
      seed: [...aKitchen(), aPantry({ id: 'p-2', homeId: 'home-1' })],
    });
    expect(screen.queryByTestId(barcodeTestIDs.scanTray)).toBeNull();
    expect(screen.getByText(t('status.scanning'))).toBeVisible();
  });

  it('opens the confirmation once done', async () => {
    const { server } = await scanForPantry();
    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);

    await userEvent.setup().press(screen.getByTestId(barcodeTestIDs.scanDone));

    expect(
      screen.getByText(
        standInText('Barcode', {
          screen: 'ScanReview',
          params: { pantryId: PANTRY_ID },
          pop: true,
        }),
      ),
    ).toBeVisible();
  });

  it('marks an allergy at the camera, and counts nothing behind the pop-up that names it', async () => {
    const { server } = await scanForPantry({
      server: anApiKnowing({
        [TOMATO_CODE]: {
          ...TOMATOES,
          allergyOf: [
            { memberId: 'member-home-1-u-sam', intolerance: 'PEANUT' },
          ],
        },
      }),
      seed: aKitchen({
        members: [
          {
            userId: 'u-sam',
            name: 'Sam',
            restrictions: [
              { id: 'r-peanut', intolerance: 'PEANUT', severity: 'ALLERGY' },
            ],
          },
        ],
      }),
    });

    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);

    const tray = within(screen.getByTestId(barcodeTestIDs.scanTray));
    await userEvent.setup().press(
      tray.getByRole('button', {
        name: new RegExp(t('dietaryProfile.avoidSeverity.allergy')),
      }),
    );
    await userEvent
      .setup()
      .press(screen.getByTestId(barcodeTestIDs.householdAlerts));
    expect(screen.getByText('Sam')).toBeVisible();
    expect(screen.getByText(t('dietaryAlerts.checkLabel'))).toBeVisible();

    await held(TOMATO_CODE);
    expect(tray.getByDisplayValue('1')).toBeVisible();
  });

  it('counts on without a connection, and names what it counted once there is one', async () => {
    useStore.setState({ isOnline: false, apiReachable: false });
    const { server } = await scanForPantry();

    await held(TOMATO_CODE);
    await held(TOMATO_CODE);

    expect(screen.getByText(t('scanList.waiting'))).toBeVisible();
    expect(countOf(TOMATO_CODE)).toBe('2');
    expect(codesLookedUp(server)).toEqual([]);

    act(() => {
      useStore.setState({ isOnline: true, apiReachable: true });
    });
    await server.answered(ItemByLookupDocument);
    expect(countOf('Tomatoes')).toBe('2');
  });

  it('says what it keeps as the camera closes, with a way to it', async () => {
    const { server } = await scanForPantry();
    await held(TOMATO_CODE);
    await held(TOMATO_CODE);
    await server.answered(ItemByLookupDocument);

    act(() => navigationRef.goBack());

    expect(screen.getByText(standInText('Home'))).toBeVisible();
    const [message, options] =
      jest.mocked(toastService.info).mock.lastCall ?? [];
    expect(message).toBe(t('scanList.kept', { count: 2 }));
    act(() => options?.action?.onPress());
    expect(
      screen.getByText(
        standInText('Barcode', {
          screen: 'ScanReview',
          params: { pantryId: PANTRY_ID },
          pop: true,
        }),
      ),
    ).toBeVisible();
  });

  it('says nothing as it closes with nothing scanned', async () => {
    await scanForPantry();

    act(() => navigationRef.goBack());

    expect(toastService.info).not.toHaveBeenCalled();
  });
});
