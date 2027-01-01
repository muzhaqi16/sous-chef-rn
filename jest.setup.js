'use no memo';
/**
 * Jest Global Setup
 *
 * - Official library mocks are used where they work out of the box
 * - Custom mocks for packages without usable official mocks live in __tests__/setup/mocks/
 * - Simple mocks live in __mocks__/ (automatic Jest resolution for node_modules)
 * - ORDERING: react-native-nitro-modules is resolved via moduleNameMapper (jest.config.js)
 */

// ---------------------------------------------------------------------------
// Official library mocks
// ---------------------------------------------------------------------------
jest.mock('react-native-notify-kit', () =>
  require('react-native-notify-kit/jest-mock'),
);
jest.mock('react-native-permissions', () =>
  require('react-native-permissions/mock'),
);

// ---------------------------------------------------------------------------
// Window — an upright phone's, its text at the default size. React Native's
// preset reports a tablet's, 750 wide, with text at twice its size. Set before
// any module reads it as it loads; a test that means another size sets its own.
// ---------------------------------------------------------------------------
const PHONE_WINDOW = { width: 390, height: 844, scale: 3, fontScale: 1 };
require('react-native').Dimensions.set({
  window: PHONE_WINDOW,
  screen: PHONE_WINDOW,
});

// ---------------------------------------------------------------------------
// Custom mocks (no usable official mock, or official mock is inadequate)
// ---------------------------------------------------------------------------
// Unistyles must be first — depends on nitro-modules (resolved via moduleNameMapper)
require('./__tests__/setup/mocks/react-native-unistyles');
require('./__tests__/setup/mocks/react-native-reanimated');
require('./__tests__/setup/mocks/react-native-gesture-handler');
require('./__tests__/setup/mocks/react-native-safe-area-context');
require('./__tests__/setup/mocks/gorhom-bottom-sheet');
require('./__tests__/setup/mocks/react-native-mmkv');
require('./__tests__/setup/mocks/react-native-device-info');
require('./__tests__/setup/mocks/react-native-keychain');
require('./__tests__/setup/mocks/react-native-keyboard-controller');
require('./__tests__/setup/mocks/react-native-haptic-feedback');
require('./__tests__/setup/mocks/react-native-performance');
require('./__tests__/setup/mocks/shopify-flash-list');
require('./__tests__/setup/mocks/shopify-react-native-skia');
require('./__tests__/setup/mocks/react-native-vision-camera');
require('./__tests__/setup/mocks/react-native-host-views');
require('./__tests__/setup/mocks/react-native-menu');

// ---------------------------------------------------------------------------
// Globals (polyfills, console suppression)
// ---------------------------------------------------------------------------
require('./__tests__/setup/globals');

// ---------------------------------------------------------------------------
// Platform — the in-memory services, installed before the core runs,
// as `index.js` installs the native ones. The screen hooks are the app's, so a
// core hook navigates the stack the test renders.
// ---------------------------------------------------------------------------
const device =
  require('./__tests__/helpers/memoryPlatform').installMemoryPlatform({
    screen: require('./src/hooks/navigation/screenHooks')
      .reactNavigationScreenHooks,
  });
// Then the persisted stores, as `index.js` starts them right after its install.
require('./src/store/persistedStores').startPersistedStores();

// Each test starts at a fresh install: every store reset (`__mocks__/zustand.ts`),
// no session in the secure store the root store hydrates from. Before the test,
// as a builder's `afterEach` runs after this file's; required here, as a module
// reset would load RNTL again inside the hook.
const { act } = require('@testing-library/react-native');
const { resetAllStores } = require('zustand');
beforeEach(async () => {
  await device.secureStore.clearSessionTokens();
  await act(() => resetAllStores());
});

// ---------------------------------------------------------------------------
// i18n — initialize i18next so useTranslation() returns real strings in tests
// instead of raw keys. This mirrors index.js's boot-time init.
// ---------------------------------------------------------------------------
require('./src/i18n/config');

// ---------------------------------------------------------------------------
// Environment — apply the shared mock from `src/utils/__mocks__/environment.ts`
// globally. Without this, modules that read Environment at load time (e.g.
// `telemetrySlice.ts:initialTelemetryState`) crash whenever a test pulls them
// in transitively without first writing a per-suite factory mock. The shared
// mock provides safe defaults; a test that needs bespoke values overrides
// one with `(Environment.x as jest.Mock).mockReturnValue(...)`, never a factory.
// ---------------------------------------------------------------------------
jest.mock('#utils/environment');

// ---------------------------------------------------------------------------
// Telemetry — apply the shared mock from `src/services/telemetry/__mocks__/`
// globally. The real facade reads `Environment` (auto-mocked to development
// above) and the OTLP endpoints in `env.generated.ts`, which is enough to
// enable its HTTP transport. Jest has no `fetch` mock, so any test that
// triggers an error-level log flushes immediately and ships fixture strings
// ('boom', 'Display failed', …) to the real Loki/Mimir hosts. Suites testing
// the telemetry internals import `TelemetryService` / `HttpTransport`
// directly and are unaffected.
// ---------------------------------------------------------------------------
jest.mock('#services/telemetry');

// Toasts, alerts and token refresh are auto-mocked for every suite (the token
// modules from `src/apollo/links/__mocks__/`); a suite asserts with
// `jest.mocked(toastService.error)`, and one that needs the real module calls
// `jest.unmock`.
jest.mock('#services/toastService');
jest.mock('#services/alertService');
jest.mock('#apollo/links/tokenScheduler');
jest.mock('#apollo/links/refreshToken');

// ---------------------------------------------------------------------------
// @react-native-firebase/messaging (FCM) — native module, absent under jest.
// Provide a minimal mock so anything importing the native push provider (App.tsx
// → nativePushProvider) loads. Suites that assert on push can override.
// ---------------------------------------------------------------------------
jest.mock('@react-native-firebase/messaging', () => ({
  __esModule: true,
  getMessaging: jest.fn(() => ({})),
  getToken: jest.fn().mockResolvedValue('mock-fcm-token'),
  requestPermission: jest.fn().mockResolvedValue(1),
  onTokenRefresh: jest.fn(() => jest.fn()),
  setBackgroundMessageHandler: jest.fn(),
  onNotificationOpenedApp: jest.fn(() => jest.fn()),
  getInitialNotification: jest.fn().mockResolvedValue(null),
  AuthorizationStatus: {
    NOT_DETERMINED: -1,
    DENIED: 0,
    AUTHORIZED: 1,
    PROVISIONAL: 2,
  },
}));

// ---------------------------------------------------------------------------
// Timers must never be the reason a worker cannot exit
//
// Jest force-kills a worker whose event loop is still held open when its files
// finish ("A worker process has failed to exit gracefully"), and a pending real
// timer is enough to do it. Plenty of those are legitimate: production code
// arms long safety nets — a 30s pending-delete sweep, a 10s WebSocket stability
// window — that outlive the test which triggered them, and chasing each one
// into a per-suite teardown is endless.
//
// So unref every real timer instead. An unref'd timer still fires normally
// while the worker has work to do (its IPC channel keeps the loop alive); it
// simply stops being something the process must wait on before exiting.
//
// This is a worker-exit guard, NOT a leak detector: it deliberately silences
// the warning, so it cannot tell you about a genuine runaway timer in
// production code. `npx jest --detectOpenHandles <paths>` still names them, and
// remains the tool to reach for.
//
// Assigning over the globals composes with fake timers: `jest.useFakeTimers()`
// saves whatever is installed (these wrappers) and `useRealTimers()` puts it
// back, so a suite can still swap in fake timers freely.
// ---------------------------------------------------------------------------
const unrefTimer = timer => {
  if (timer && typeof timer.unref === 'function') timer.unref();
  return timer;
};

const realSetTimeout = global.setTimeout;
const realSetInterval = global.setInterval;

global.setTimeout = (...args) => unrefTimer(realSetTimeout(...args));
global.setInterval = (...args) => unrefTimer(realSetInterval(...args));

// `promisify()` looks for `util.promisify.custom`, a SYMBOL — not the
// `__promisify__` property, which is a @types/node declaration with no runtime
// existence. Copying `__promisify__` assigned `undefined`, and the arrow
// wrappers above do not inherit the symbol, so `promisify(setTimeout)` threw
// instead of resolving.
//
// Only `setTimeout` carries it; Node defines no custom promisifier for
// `setInterval` (the async-iterator form lives in `timers/promises`), so there
// is nothing to forward there.
const { promisify } = require('util');
global.setTimeout[promisify.custom] = realSetTimeout[promisify.custom];
