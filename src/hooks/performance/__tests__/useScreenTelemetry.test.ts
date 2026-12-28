import { renderHook } from '@testing-library/react-native';
import { useScreenTelemetry } from '../useScreenTelemetry';
import { Telemetry } from '#services/telemetry';

// Mock requestIdleCallback / cancelIdleCallback for the test environment
const mockRequestIdleCallback = jest.fn(
  (cb: (deadline: IdleDeadline) => void) => {
    cb({ didTimeout: false, timeRemaining: () => 50 });
    return 1;
  },
);
const mockCancelIdleCallback = jest.fn();

type IdleGlobal = typeof globalThis & {
  requestIdleCallback: typeof requestIdleCallback;
  cancelIdleCallback: typeof cancelIdleCallback;
};

beforeAll(() => {
  (globalThis as IdleGlobal).requestIdleCallback = mockRequestIdleCallback;
  (globalThis as IdleGlobal).cancelIdleCallback = mockCancelIdleCallback;
});

afterAll(() => {
  Reflect.deleteProperty(globalThis, 'requestIdleCallback');
  Reflect.deleteProperty(globalThis, 'cancelIdleCallback');
});

describe('useScreenTelemetry', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('records screen_ready on mount when isReady is true (default)', () => {
    const getProperties = () => ({ home_id: '123', item_count: 5 });

    renderHook(() => useScreenTelemetry('PantryMain', getProperties));

    expect(Telemetry.trackEvent).toHaveBeenCalledTimes(1);
    expect(Telemetry.trackEvent).toHaveBeenCalledWith('screen_ready', {
      screen_name: 'PantryMain',
      home_id: '123',
      item_count: 5,
    });
  });

  it('records nothing while isReady is false', () => {
    const getProperties = () => ({ home_id: '123' });

    renderHook(() => useScreenTelemetry('PantryMain', getProperties, false));

    expect(Telemetry.trackEvent).not.toHaveBeenCalled();
  });

  it('records screen_ready once isReady turns true', () => {
    const getProperties = () => ({ discovery_count: 3 });

    const { rerender } = renderHook(
      (props: { ready: boolean }) =>
        useScreenTelemetry('RecipeMain', getProperties, props.ready),
      { initialProps: { ready: false } },
    );

    expect(Telemetry.trackEvent).not.toHaveBeenCalled();

    rerender({ ready: true });

    expect(Telemetry.trackEvent).toHaveBeenCalledTimes(1);
    expect(Telemetry.trackEvent).toHaveBeenCalledWith('screen_ready', {
      screen_name: 'RecipeMain',
      discovery_count: 3,
    });
  });

  it('fires only once even if isReady toggles multiple times', () => {
    const getProperties = () => ({ item_count: 10 });

    const { rerender } = renderHook(
      (props: { ready: boolean }) =>
        useScreenTelemetry('ShoppingListMain', getProperties, props.ready),
      { initialProps: { ready: true } },
    );

    expect(Telemetry.trackEvent).toHaveBeenCalledTimes(1);

    // Toggle off and on
    rerender({ ready: false });
    rerender({ ready: true });

    // Should still have been called only once due to firedRef guard
    expect(Telemetry.trackEvent).toHaveBeenCalledTimes(1);
  });

  it('records screen_ready when ready again after falling back before it fired', () => {
    mockRequestIdleCallback.mockImplementationOnce(() => 42);
    const { rerender } = renderHook(
      (props: { ready: boolean }) =>
        useScreenTelemetry('ShoppingListMain', () => ({}), props.ready),
      { initialProps: { ready: true } },
    );

    rerender({ ready: false });
    expect(mockCancelIdleCallback).toHaveBeenCalledWith(42);
    rerender({ ready: true });

    expect(Telemetry.trackEvent).toHaveBeenCalledTimes(1);
  });

  it('reads properties lazily at fire time', () => {
    let counter = 0;
    const getProperties = () => {
      counter += 1;
      return { item_count: counter };
    };

    renderHook(() => useScreenTelemetry('ProfileScreen', getProperties));

    expect(Telemetry.trackEvent).toHaveBeenCalledWith(
      'screen_ready',
      expect.objectContaining({
        screen_name: 'ProfileScreen',
        item_count: expect.any(Number),
      }),
    );
  });

  it('calls cancelIdleCallback on unmount', () => {
    const getProperties = () => ({});

    // Override requestIdleCallback to return handle but not execute immediately
    mockRequestIdleCallback.mockImplementationOnce(() => 42);

    const { unmount } = renderHook(() =>
      useScreenTelemetry('MealPlanMain', getProperties),
    );

    unmount();

    expect(mockCancelIdleCallback).toHaveBeenCalledWith(42);
  });

  it("never counts a screen view, which is the navigator's", () => {
    renderHook(() => useScreenTelemetry('PantryMain', () => ({})));

    expect(Telemetry.trackScreen).not.toHaveBeenCalled();
  });

  it('uses requestIdleCallback to defer tracking', () => {
    const getProperties = () => ({ line_count: 2 });

    renderHook(() => useScreenTelemetry('StoreMode', getProperties));

    expect(mockRequestIdleCallback).toHaveBeenCalled();
  });
});
