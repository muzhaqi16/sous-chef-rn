import type { EffectCallback } from 'react';
import type {
  DensityPreference,
  FontScalePreference,
  ThemePreference,
} from '#store/slices/preferenceTypes';
import type { ImageFile } from '#types/media';

/**
 * Build-time configuration. Every value is a string or unset, and consumers
 * parse their own; an empty value arrives as unset.
 */
export interface Env {
  NODE_ENV?: string;
  API_URL?: string;
  WEB_SOCKET_URL?: string;
  API_KEY?: string;
  WEB_APP_URL?: string;
  GRAPHQL_BATCH_ENABLED?: string;
  OTLP_METRICS_ENDPOINT?: string;
  OTLP_METRICS_AUTH_USERNAME?: string;
  OTLP_METRICS_AUTH_PASSWORD?: string;
  OTLP_LOGS_ENDPOINT?: string;
  OTLP_LOGS_AUTH_USERNAME?: string;
  OTLP_LOGS_AUTH_PASSWORD?: string;
  GRAPHQL_TELEMETRY_SAMPLE_RATE?: string;
  DEV_API_URL?: string;
  DEV_WS_URL?: string;
  STAGING_API_URL?: string;
  STAGING_WS_URL?: string;
  PROD_API_URL?: string;
  PROD_WS_URL?: string;
  ENABLE_DEBUG_LOGS?: string;
  ENABLE_PRODUCTION_LOGS?: string;
  GIT_SHA?: string;
  BUILD_ID?: string;
  HERMES_PROFILE_STARTUP?: string;
  ALLOW_LAUNCH_ARG_AUTH?: string;
  FEATURE_FLAGS?: string;
  MEASURE_LIST_TIMINGS?: string;
}

/**
 * Synchronous key-value storage. Reads and writes throw until `ready()`
 * resolves; the host starts opening it before any React code runs. Members are
 * called with the `deviceStorage` proxy as `this`, so none may rely on it.
 */
export interface KeyValueStore {
  set(key: string, value: string | number | boolean): void;
  getString(key: string): string | undefined;
  getNumber(key: string): number | undefined;
  getBoolean(key: string): boolean | undefined;
  contains(key: string): boolean;
  remove(key: string): boolean;
  getAllKeys(): string[];
  clearAll(): void;
  ready(): Promise<void>;
  isReady(): boolean;
  /** The store fell back to an unencrypted copy: nothing secret may be written. */
  isRecovery(): boolean;
  /** It opened with nothing in it: a reinstall or cleared app data. */
  openedWithEmptyStore(): boolean;
}

/**
 * Synchronous key-value storage in its own unencrypted file, which the OS
 * backup carries to a new phone: never anything secret or an account's.
 */
export interface BackedUpStore {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

/** `error` is a read that failed, never an absence: only `absent` means no session. */
export type SessionTokenLoadResult =
  | { status: 'ok'; tokens: SessionTokens }
  | { status: 'absent' }
  | { status: 'error' };

/** Only `absent` may lead to minting a new id. */
export type DeviceIdLoadResult =
  | { status: 'ok'; deviceId: string }
  | { status: 'absent' }
  | { status: 'error' };

/** A session's tokens, parked until the server confirms its revoke. */
export interface PendingRevocation {
  refreshToken: string;
  accessToken: string | null;
}

/** Storage for what must outlive the key-value store and stay out of it. */
export interface SecureStore {
  saveSessionTokens(tokens: SessionTokens): Promise<boolean>;
  loadSessionTokens(): Promise<SessionTokenLoadResult>;
  clearSessionTokens(): Promise<boolean>;
  saveDeviceId(deviceId: string): Promise<boolean>;
  loadDeviceId(): Promise<DeviceIdLoadResult>;
  addPendingRevocation(revocation: PendingRevocation): Promise<boolean>;
  loadPendingRevocations(): Promise<PendingRevocation[]>;
  removePendingRevocation(refreshToken: string): Promise<void>;
}

export interface PlatformInfo {
  os: 'ios' | 'android' | 'web';
  /** The installed build's version, which the server's client-version gate reads. */
  appVersion: string;
  isEmulator: boolean;
  /** A tablet rather than a phone; false on the web. */
  isTablet: boolean;
}

/** `unknown` is the state before the first report, which is not "away". */
export type AppLifecycleState =
  | 'active'
  | 'inactive'
  | 'background'
  | 'unknown';

export interface AppLifecycle {
  current(): AppLifecycleState;
  /** Returns the unsubscribe. */
  subscribe(listener: (state: AppLifecycleState) => void): () => void;
}

export interface AppearanceSettings {
  primaryColorOverride: string | null;
  densityPreference: DensityPreference | null;
  fontScalePreference: FontScalePreference | null;
  highContrast: boolean;
}

export interface Appearance {
  applyTheme(theme: ThemePreference): void;
  apply(settings: AppearanceSettings): void;
  /**
   * Reports whether the phone asks for higher contrast soon after, then every
   * change; returns the unsubscribe.
   */
  subscribeHighContrast(listener: (on: boolean) => void): () => void;
}

export interface ImagePrefetch {
  /** Warms the image cache; never throws. */
  prefetch(uris: string[]): void;
}

/** What the network reports; `isConnected: null` is before its first report. */
export interface ConnectivityState {
  isConnected: boolean | null;
  /** `null` until the host has probed it. */
  isInternetReachable: boolean | null;
  type: string;
}

export interface Connectivity {
  /** Reports the current state soon after, then every change; returns the unsubscribe. */
  subscribe(listener: (state: ConnectivityState) => void): () => void;
}

/** The feedback an action gives when it runs; a host without it does nothing. */
export interface Haptics {
  selection(): void;
  /** Something finished well, such as setting up the app. */
  success(): void;
  warning(): void;
}

/** The host's screen reader, when one is running. */
export interface ScreenReader {
  /** Speaks `message` without moving focus; does nothing with no reader on. */
  announce(message: string): void;
  /** Reports whether a reader is on soon after, then every change; returns the unsubscribe. */
  subscribe(listener: (on: boolean) => void): () => void;
  /**
   * Reports once how long UI offering a control stays for this person: `ms`,
   * or the OS's accessibility timeout when that is longer. Returns the cancel.
   */
  recommendedTimeout(ms: number, listener: (ms: number) => void): () => void;
}

/** The OS's own rating prompt; whether it appears is the OS's call. */
export interface ReviewPrompt {
  request(): void;
}

/**
 * What the store said about this install: the `referrer` its link carried
 * (a query string, empty when none) and when the install began, in ms.
 */
export interface InstallReferral {
  referrer: string;
  installBeganAt: number;
}

/**
 * The store's install referrer; null where the store keeps none (iOS) or never
 * will. Rejects when the store cannot answer NOW, so a later launch asks again.
 */
export interface InstallReferrer {
  read(): Promise<InstallReferral | null>;
}

/** Whether the device's place may be read; `null` until the person is asked. */
export type LocationAccess = 'granted' | 'denied' | 'blocked' | 'unavailable';

/**
 * The device's place, about a kilometre wide: enough to find nearby stores.
 * Asked for only when the person wants it, and never more precise.
 */
export interface ApproximateLocation {
  access(): Promise<LocationAccess | null>;
  /** The OS's own prompt; the answer it settles on. */
  requestAccess(): Promise<LocationAccess>;
  /** `off` when location is switched off; null when the device cannot say. */
  currentPlace(): Promise<{ lat: number; lng: number } | 'off' | null>;
  openSettings(): void;
}

/**
 * The app's language, kept by the phone as its per-app language. Android lets
 * the app set it; iOS only its page in the phone's settings.
 */
export interface AppLanguage {
  /** Whether `set` reaches the phone; where it does not, `openSettings` does. */
  readonly setsInApp: boolean;
  /** Sets the phone's per-app language for the app, a BCP 47 tag. */
  set(tag: string): void;
  /** Opens the app's page in the phone's settings. */
  openSettings(): void;
}

/** How a picked file joins a multipart body. */
export interface FileParts {
  append(form: FormData, name: string, file: ImageFile, mimeType: string): void;
}

/**
 * Where the core asks to go, named by destination rather than by route. The
 * host maps each onto its own navigation; the core never names a screen.
 */
export interface NavigationIntents {
  /** Back, when there is somewhere to go back to. */
  goBack(): void;
  toAuth(): void;
  toVerifyEmail(): void;
  toJoinHomeByCode(joinCode?: string, landingListId?: string): void;
  toJoinByShareCode(shareCode: string): void;
  /** A link whose kind the server says. */
  toJoinByLink(code: string): void;
  toRecipeDetail(params: { recipeId: string }): void;
  toRecipeCreate(params?: { captureId?: string }): void;
}

/**
 * Hooks over the host's navigator, called inside a screen: the screen a hook
 * runs in is the one it navigates from and whose focus it reads.
 */
export interface ScreenHooks {
  useNavigationIntents(): NavigationIntents;
  /** Runs while the screen is focused; a new `effect` identity re-runs it. */
  useScreenFocusEffect(effect: EffectCallback): void;
}

/** A value a SQLite statement binds or reads. */
export type SqlValue = string | number | null;

/** One row a statement read, by column name. */
export type SqlRow = Readonly<Record<string, SqlValue>>;

/**
 * An open SQLite database. Statements run synchronously and one at a time, so
 * the reads after a write see what it wrote.
 */
export interface SqlConnection {
  /** Runs one statement and returns the rows it read. */
  run(sql: string, params?: readonly SqlValue[]): SqlRow[];
  /** Runs one statement and returns each row's values in column order. */
  runRaw(sql: string, params?: readonly SqlValue[]): SqlValue[][];
  close(): void;
}

/**
 * How a database opened: from its file, made anew because its file could not
 * be read under the key, or in memory because no file could be used.
 */
export type RowDatabaseOpening = 'opened' | 'remade' | 'memory';

export interface OpenedDatabase {
  connection: SqlConnection;
  opening: RowDatabaseOpening;
}

/**
 * The device's SQLite databases, encrypted at rest. Synchronous, as the driver
 * is: the key is the one device storage opened with, so a database opens once
 * storage is ready, in the same step that reads the rest of it.
 */
export interface RowDatabase {
  /**
   * Opens or creates `name`. Where no encrypted file can be used, the database
   * is held in memory for the run, so nothing reaches the disk. With `onlyCopy`
   * no server holds what it keeps: an open that fails throws, the file as it was.
   */
  open(name: string, options?: { onlyCopy?: boolean }): OpenedDatabase;
  /** Deletes `name` and everything it holds. */
  remove(name: string): void;
}

export interface PlatformServices {
  environment: Env;
  keyValueStore: KeyValueStore;
  backedUpStore: BackedUpStore;
  secureStore: SecureStore;
  platformInfo: PlatformInfo;
  appLifecycle: AppLifecycle;
  connectivity: Connectivity;
  appearance: Appearance;
  imagePrefetch: ImagePrefetch;
  haptics: Haptics;
  screenReader: ScreenReader;
  reviewPrompt: ReviewPrompt;
  installReferrer: InstallReferrer;
  approximateLocation: ApproximateLocation;
  appLanguage: AppLanguage;
  fileParts: FileParts;
  screen: ScreenHooks;
  rowDatabase: RowDatabase;
}
