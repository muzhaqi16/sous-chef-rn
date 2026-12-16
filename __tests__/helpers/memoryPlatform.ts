'use no memo';
// Test infrastructure: the compiler outlines closures out of these hook-named
// fakes, losing the state they capture.
import { useEffect, useSyncExternalStore } from 'react';
import { createNodeRowDatabase } from './nodeRowDatabase';
import { installPlatform, requirePlatform } from '#platform/install';
import { streamedFileParts } from '#native/fileParts';
import type {
  AppLifecycle,
  Appearance,
  AppLifecycleState,
  Connectivity,
  ConnectivityState,
  DeviceIdLoadResult,
  KeyValueStore,
  NavigationIntents,
  PendingRevocation,
  PlatformServices,
  ScreenHooks,
  SecureStore,
  SessionTokens,
} from '#platform/ports';

/** A key-value store over a Map, open from the start. */
export function createMemoryKeyValueStore(): KeyValueStore {
  const values = new Map<string, string | number | boolean>();
  const read = <T>(key: string, type: string): T | undefined => {
    const value = values.get(key);
    return typeof value === type ? (value as T) : undefined;
  };
  return {
    set: (key, value) => {
      values.set(key, value);
    },
    getString: key => read<string>(key, 'string'),
    getNumber: key => read<number>(key, 'number'),
    getBoolean: key => read<boolean>(key, 'boolean'),
    contains: key => values.has(key),
    remove: key => values.delete(key),
    getAllKeys: () => [...values.keys()],
    clearAll: () => values.clear(),
    ready: () => Promise.resolve(),
    isReady: () => true,
    isRecovery: () => false,
    openedWithEmptyStore: () => false,
  };
}

export function createMemorySecureStore(): SecureStore {
  let tokens: SessionTokens | null = null;
  let deviceId: string | null = null;
  let revocations: PendingRevocation[] = [];
  return {
    saveSessionTokens: async next => {
      tokens = { ...next };
      return true;
    },
    loadSessionTokens: async () =>
      tokens ? { status: 'ok', tokens: { ...tokens } } : { status: 'absent' },
    clearSessionTokens: async () => {
      tokens = null;
      return true;
    },
    saveDeviceId: async next => {
      deviceId = next;
      return true;
    },
    loadDeviceId: async (): Promise<DeviceIdLoadResult> =>
      deviceId ? { status: 'ok', deviceId } : { status: 'absent' },
    addPendingRevocation: async revocation => {
      revocations = [
        ...revocations.filter(
          entry => entry.refreshToken !== revocation.refreshToken,
        ),
        revocation,
      ];
      return true;
    },
    loadPendingRevocations: async () => [...revocations],
    removePendingRevocation: async refreshToken => {
      revocations = revocations.filter(
        entry => entry.refreshToken !== refreshToken,
      );
    },
  };
}

/** An app lifecycle a test moves with `moveTo`. */
export function createMemoryAppLifecycle(): AppLifecycle & {
  moveTo: (state: AppLifecycleState) => void;
} {
  let state: AppLifecycleState = 'active';
  const listeners = new Set<(next: AppLifecycleState) => void>();
  return {
    current: () => state,
    subscribe: listener => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    moveTo: next => {
      state = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

/**
 * Connectivity a test moves with `report`: connected over wifi until then, and
 * reported to each subscriber as it subscribes, as NetInfo reports its state.
 */
export function createMemoryConnectivity(): Connectivity & {
  report: (state: ConnectivityState) => void;
} {
  let state: ConnectivityState = {
    isConnected: true,
    isInternetReachable: true,
    type: 'wifi',
  };
  const listeners = new Set<(next: ConnectivityState) => void>();
  return {
    subscribe: listener => {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    report: next => {
      state = next;
      for (const listener of [...listeners]) listener(next);
    },
  };
}

/**
 * Appearance that applies nothing, and a phone a test moves with
 * `reportHighContrast`: not asking for more contrast until then, and reported
 * to each subscriber as it subscribes.
 */
export function createMemoryAppearance(): Appearance & {
  reportHighContrast: (on: boolean) => void;
} {
  let asks = false;
  const listeners = new Set<(on: boolean) => void>();
  return {
    applyTheme: () => {},
    apply: () => {},
    subscribeHighContrast: listener => {
      listeners.add(listener);
      listener(asks);
      return () => {
        listeners.delete(listener);
      };
    },
    reportHighContrast: on => {
      asks = on;
      for (const listener of [...listeners]) listener(on);
    },
  };
}

/** Intents that go nowhere. A test spies on the one it asserts, reached through
 * `requirePlatform('screen').useNavigationIntents()`. */
const memoryNavigationIntents: NavigationIntents = {
  goBack: () => {},
  toAuth: () => {},
  toVerifyEmail: () => {},
  toJoinHomeByCode: () => {},
  toJoinByShareCode: () => {},
  toRecipeDetail: () => {},
  toRecipeCreate: () => {},
};

/** Screen hooks a test drives: every screen focused until `setFocused`. */
export interface MemoryScreen extends ScreenHooks {
  setFocused(focused: boolean): void;
}

function createMemoryScreen(): MemoryScreen {
  let focused = true;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  const useIsScreenFocused = () =>
    useSyncExternalStore(subscribe, () => focused);
  return {
    useNavigationIntents: () => memoryNavigationIntents,
    useScreenFocusEffect: effect => {
      const isFocused = useIsScreenFocused();
      useEffect(() => (isFocused ? effect() : undefined), [isFocused, effect]);
    },
    setFocused: next => {
      focused = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

/** Every service in memory, with the values the native mocks report. */
export function createMemoryPlatform(): PlatformServices {
  return {
    // `FEATURE_FLAGS=<flag>=on npx jest …` runs a suite as that build would.
    environment: { NODE_ENV: 'test', FEATURE_FLAGS: process.env.FEATURE_FLAGS },
    keyValueStore: createMemoryKeyValueStore(),
    backedUpStore: createMemoryKeyValueStore(),
    secureStore: createMemorySecureStore(),
    platformInfo: {
      os: 'ios',
      appVersion: '1.0.0',
      isEmulator: false,
      isTablet: false,
    },
    appLifecycle: createMemoryAppLifecycle(),
    connectivity: createMemoryConnectivity(),
    appearance: createMemoryAppearance(),
    imagePrefetch: { prefetch: () => {} },
    haptics: { selection: () => {}, success: () => {}, warning: () => {} },
    // No reader on and no accessibility timeout; a test that needs one spies.
    screenReader: {
      announce: () => {},
      subscribe: listener => {
        listener(false);
        return () => {};
      },
      recommendedTimeout: (ms, listener) => {
        listener(ms);
        return () => {};
      },
    },
    reviewPrompt: { request: () => {} },
    // A host whose store keeps no referrer, as iOS; a test that needs one mocks it.
    installReferrer: { read: () => Promise.resolve(null) },
    // A test host that has never been asked; a test that needs a place mocks it.
    approximateLocation: {
      access: () => Promise.resolve(null),
      requestAccess: () => Promise.resolve('denied'),
      currentPlace: () => Promise.resolve(null),
      openSettings: () => {},
    },
    // Android's: the app sets the phone's per-app language itself. A test
    // spies on `set`, or swaps the host for iOS's.
    appLanguage: { setsInApp: true, set: () => {}, openSettings: () => {} },
    fileParts: streamedFileParts,
    screen: createMemoryScreen(),
    rowDatabase: createNodeRowDatabase(),
  };
}

export function installMemoryPlatform(): PlatformServices {
  const platform = createMemoryPlatform();
  installPlatform(platform);
  return platform;
}

/** The intents every memory screen navigates with, for a test to spy on. */
export const memoryIntents = (): NavigationIntents =>
  requirePlatform('screen').useNavigationIntents();

/** The installed app lifecycle, to move between foreground and background. */
export const memoryLifecycle = (): ReturnType<
  typeof createMemoryAppLifecycle
> =>
  requirePlatform('appLifecycle') as ReturnType<
    typeof createMemoryAppLifecycle
  >;

/** The installed connectivity, to report the network going and coming back. */
export const memoryConnectivity = (): ReturnType<
  typeof createMemoryConnectivity
> =>
  requirePlatform('connectivity') as ReturnType<
    typeof createMemoryConnectivity
  >;

/** The installed appearance, to report the phone asking for more contrast. */
export const memoryAppearance = (): ReturnType<typeof createMemoryAppearance> =>
  requirePlatform('appearance') as ReturnType<typeof createMemoryAppearance>;

/** The installed SQLite host, to see what a database still holds. */
export const memoryRowDatabase = (): ReturnType<typeof createNodeRowDatabase> =>
  requirePlatform('rowDatabase') as ReturnType<typeof createNodeRowDatabase>;

/** The installed screen hooks, to blur and refocus every screen. */
export const memoryScreen = (): MemoryScreen =>
  requirePlatform('screen') as MemoryScreen;
