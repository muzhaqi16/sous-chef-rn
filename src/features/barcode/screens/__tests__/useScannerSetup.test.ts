import { act, screen } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { alertService } from '#services/alertService';
import { useScannerSetup, type ScannerContext } from '../useScannerSetup';

type ScannerOptions = Parameters<typeof useScannerSetup>[0];

// Capture the handler passed to setScannerProps
let capturedHandler: (() => void) | undefined;
const mockSetScannerProps = jest.fn((handler?: () => void) => {
  capturedHandler = handler;
});

jest.mock('#context/TabBarActionsContext', () => ({
  useTabBarSetters: () => ({ setScannerProps: mockSetScannerProps }),
}));

/** The scanner and the homes, as the hook's navigation reaches them. */
const reached = { Barcode: standIn, HomeManagement: standIn };

/** The hook on a screen that can open the scanner. */
const renderScanner = (options: ScannerOptions) =>
  renderHookOnDevice((props: ScannerOptions) => useScannerSetup(props), {
    initialProps: options,
    screens: reached,
  });

/** Scans, as the tab bar's scanner button does. */
const scan = () => {
  act(() => {
    capturedHandler?.();
  });
};

/** The scanner, opened for `context`. */
const scannerFor = (context: ScannerContext) =>
  screen.queryByText(
    standInText('Barcode', { screen: 'BarcodeScanner', params: context }),
  );

beforeEach(() => {
  jest.clearAllMocks();
  capturedHandler = undefined;
});

describe('useScannerSetup', () => {
  const defaultOptions: ScannerOptions = {
    homeId: 'home-1',
    context: { source: 'pantry', pantryId: 'p-1' },
  };

  it('calls setScannerProps with handler and true on mount', () => {
    renderScanner(defaultOptions);

    expect(mockSetScannerProps).toHaveBeenCalledWith(
      expect.any(Function),
      true,
    );
  });

  it('calls setScannerProps(undefined, false) on unmount', () => {
    const { unmount } = renderScanner(defaultOptions);

    unmount();

    expect(mockSetScannerProps).toHaveBeenLastCalledWith(undefined, false);
  });

  it('does not register scanner when enabled is false', () => {
    renderScanner({ ...defaultOptions, enabled: false });

    expect(mockSetScannerProps).not.toHaveBeenCalled();
  });

  it('navigates to barcode scanner with context when homeId is set', () => {
    renderScanner(defaultOptions);

    scan();

    expect(scannerFor(defaultOptions.context)).toBeVisible();
  });

  it('shows alert when homeId is null and no onNoHome provided', () => {
    renderScanner({ ...defaultOptions, homeId: null });

    scan();

    expect(alertService.alert).toHaveBeenCalledWith(
      'No Home Selected',
      expect.any(String),
      expect.any(Array),
    );
    expect(scannerFor(defaultOptions.context)).toBeNull();
  });

  it('calls onNoHome callback when homeId is null', () => {
    const onNoHome = jest.fn();

    renderScanner({ ...defaultOptions, homeId: null, onNoHome });

    scan();

    expect(onNoHome).toHaveBeenCalled();
    expect(alertService.alert).not.toHaveBeenCalled();
  });

  it('reads latest homeId from ref (not stale closure)', () => {
    const { rerender } = renderScanner({ ...defaultOptions, homeId: null });

    // Initially homeId is null — scanner should show alert
    scan();
    expect(alertService.alert).toHaveBeenCalled();
    jest.clearAllMocks();

    // Update homeId — effect should NOT re-run (ref pattern), but handler should read new value
    rerender({ ...defaultOptions, homeId: 'home-2' });

    scan();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(scannerFor(defaultOptions.context)).toBeVisible();
  });

  it('reads latest context from ref on scan', () => {
    const context1: ScannerContext = { source: 'pantry', pantryId: 'p-1' };
    const context2: ScannerContext = { source: 'shoppingList', listId: 'l-1' };

    const { rerender } = renderScanner({ homeId: 'home-1', context: context1 });

    rerender({ homeId: 'home-1', context: context2 });

    scan();

    expect(scannerFor(context2)).toBeVisible();
  });

  it('does not re-call setScannerProps when only homeId changes', () => {
    const { rerender } = renderScanner(defaultOptions);

    mockSetScannerProps.mockClear();

    rerender({ ...defaultOptions, homeId: 'home-2' });

    // setScannerProps should not be called again — homeId is tracked via ref
    expect(mockSetScannerProps).not.toHaveBeenCalled();
  });
});
