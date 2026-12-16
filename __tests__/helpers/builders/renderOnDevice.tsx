import React, {
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ApolloClient,
  type ApolloLink,
  type ObservableQuery,
} from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import {
  act,
  render,
  renderHook,
  type RenderOptions,
} from '@testing-library/react-native';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import type { FeatureFlag } from '#config/featureFlags';
import { overrideBuildFlags } from '#hooks/settings/useFeatureFlag';
import { useStore, type RootState } from '#store';
import { useUserId } from '#store/useAppStore';
import { isRecord } from '#utils/isRecord';
import { withDeadline } from '../cacheWaits';
import { attachReplicaForSeeds } from '../listRowSeed';
import { memoryLifecycle } from '../memoryPlatform';
import {
  deviceClient,
  drainQueue,
  relaunch,
  type ResyncHost,
} from './deviceClient';
import {
  EdgeServer as PlainEdgeServer,
  type AnswerOf as EdgeAnswerOf,
} from './edgeServer';
import { answerHeldReach } from './feed';
import {
  readerCaughtUp,
  readersBehind,
  trackFragmentReaders,
} from './fragmentReaders';
import { laysOut, measuresAt, type LaidOut } from './layout';
import { seedDevice, type Seed } from './seed';

/**
 * One answer for `TDocument` that cases share, as `EdgeServer.answers` takes
 * it.
 */
export type AnswerOf<TDocument> = EdgeAnswerOf<TDocument>;

/**
 * The `EdgeServer` a render waits on: its waits and releases run inside
 * `act`, so what an answer starts has rendered once one resolves, the
 * queries it changed included (`settled`).
 */
export class EdgeServer extends PlainEdgeServer {
  protected override async within(work: () => Promise<void>): Promise<void> {
    await act(work);
    await settled();
  }
}

interface DeviceOptions extends Omit<RenderOptions, 'wrapper'> {
  /** What the device holds before the render. */
  seed?: readonly Seed[];
  /** Where requests go: an `EdgeServer`'s link, or another fake's. */
  link?: ApolloLink;
  /** The build's flags this test states; each test starts with the build's own. */
  buildFlags?: Partial<Record<FeatureFlag, boolean>>;
  /**
   * Requests pass through the app's own links (offline read, the queue,
   * auth…) before `link`, as on a device (`deviceClient`). Opt-in for now.
   */
  realLinks?: boolean;
  /**
   * The signed-in person's change feed runs, as the app runs it, over the
   * app's links (`realLinks`) to `link`'s `EdgeServer`. Until the test states
   * the reach (`answerReach`), that server answers each read of it with the
   * scopes the device holds as it asks.
   */
  feed?: boolean;
  /**
   * The client's resync sources connect, as the host's core start connects
   * them, over the app's links (`realLinks`). In a file that runs real
   * navigation (`jest.unmock('@react-navigation/native')`), whose navigator
   * binds the app's `navigationRef`, a home tab it does not show waits until
   * shown (`homeTabOnScreen`). Opt-in.
   */
  resync?: boolean;
  /**
   * The device's store opens at launch. False: the launch's first open fails,
   * as on a device whose store will not open; trying again opens it
   * (`deviceStore`). Over the app's links (`realLinks`).
   */
  storeOpens?: boolean;
  /**
   * The session refreshes as the app's does: the app's own refresh runs where
   * jest.setup.js mocks it, sending the `RefreshToken` mutation over the app's
   * links (`realLinks`), and the session holds `DEVICE_REFRESH_TOKEN`. Opt-in.
   */
  refreshes?: boolean;
  /**
   * Where the device lays out each view as it mounts (`onLayout`), and where
   * it measures one. Unstated, it reports no layout and measures each at a
   * row's rect.
   */
  layout?: LaidOut;
}

type DeviceSetup = Pick<
  DeviceOptions,
  | 'seed'
  | 'link'
  | 'buildFlags'
  | 'realLinks'
  | 'feed'
  | 'resync'
  | 'storeOpens'
  | 'refreshes'
  | 'layout'
>;

// Only a test that stated flags resets them, so a test that mocks
// useFeatureFlag whole never reaches the seam.
let flagsStated = false;

afterEach(() => {
  if (!flagsStated) return;
  flagsStated = false;
  overrideBuildFlags();
});

// The app's store as the suite starts, hydrated. After a test that rendered on
// the device, the next test starts from it, selections and session included; a
// suite that never renders on the device keeps its own setup.
let startingStore: RootState | undefined;
let rendered = false;

/** The clients this test's renders built, whose queries `settled` waits on. */
let deviceClients: ApolloClient[] = [];

beforeAll(async () => {
  await storeHydrated();
  startingStore = useStore.getState();
});

// As the next test starts, not as this one ends: an `afterEach` registered
// after this module's (an account seed's) would put back what it saw.
beforeEach(() => {
  deviceClients = [];
  if (!rendered || !startingStore) return;
  rendered = false;
  useStore.setState(startingStore, true);
});

const SETTLE_ROUNDS = 10;

// Faked by the test, the clock Apollo delivers on is the test's to drive.
const timersFaked = (): boolean =>
  jest.isMockFunction(setTimeout) || 'clock' in setTimeout;

/**
 * Waits until each query the device watches shows what the cache holds for
 * it, and each `useFragment` reader has read what its watch holds. Apollo
 * hands what an answer or a cache write changed to the queries reading it on
 * a timer (`setTimeout`), and `useFragment` to its reader on another, both of
 * which `act` can return before; a delivery that writes again is waited on
 * too. A test that edits the cache awaits it. Probe:
 * `settledOutlastsCacheNotify.library.test.tsx`.
 */
export async function settled(): Promise<void> {
  if (timersFaked()) return;
  for (let round = 0; round < SETTLE_ROUNDS; round += 1) {
    const queries = deviceClients.flatMap(client =>
      [...client.getObservableQueries('active')].flatMap(query =>
        isBehind(client, query, query.getCurrentResult())
          ? [{ client, query }]
          : [],
      ),
    );
    const readers = readersBehind();
    if (queries.length === 0 && readers.length === 0) return;
    await act(async () => {
      await Promise.all([
        ...queries.map(({ client, query }) => caughtUp(client, query)),
        ...readers.map(readerCaughtUp),
      ]);
    });
  }
  throw new Error(
    `Reads still behind the cache after ${SETTLE_ROUNDS} deliveries`,
  );
}

/**
 * Whether a query shows other values than the cache holds for it whole. One
 * in flight, failed or uncached delivers on its own terms, so it is not.
 */
function isBehind(
  client: ApolloClient,
  query: ObservableQuery,
  {
    data,
    loading,
    error,
  }: { data: unknown; loading: boolean; error?: unknown },
): boolean {
  if (query.options.fetchPolicy === 'no-cache') return false;
  if (loading || error !== undefined || data === undefined) return false;
  const held = client.cache.diff({
    query: query.query,
    variables: query.variables,
    optimistic: true,
    returnPartialData: false,
  });
  return held.complete && !agrees(data, held.result);
}

/** Whether each field a query shows (masked) has the value the cache holds. */
function agrees(shown: unknown, held: unknown): boolean {
  if (Array.isArray(shown)) {
    return (
      Array.isArray(held) &&
      shown.length === held.length &&
      shown.every((item, at) => agrees(item, held[at]))
    );
  }
  if (isRecord(shown)) {
    return (
      isRecord(held) &&
      Object.keys(shown).every(key => agrees(shown[key], held[key]))
    );
  }
  return Object.is(shown, held);
}

/** Resolves once `query` delivers what the cache holds for it. */
function caughtUp(client: ApolloClient, query: ObservableQuery): Promise<void> {
  return withDeadline(
    done => {
      const subscription = query.subscribe(result => {
        if (!isBehind(client, query, result)) done();
      });
      return () => subscription.unsubscribe();
    },
    () =>
      `${
        query.queryName ?? 'A query'
      } still shows other values than the cache holds for it`,
  );
}

/**
 * The person comes back to the app: it moves to the background and to the
 * foreground, as the app's lifecycle reports it to the resync, and to the
 * core's lifecycle hook where the test mounts it (`useAppStateLifecycle`).
 */
export async function appForegrounded(): Promise<void> {
  act(() => {
    memoryLifecycle().moveTo('background');
    memoryLifecycle().moveTo('active');
  });
  await settled();
}

/**
 * Resolves once the device has found the API down (its breaker opened, as a
 * server down with `health('down')` makes it), and what that changes has
 * rendered.
 */
export async function apiFoundDown(): Promise<void> {
  await act(() =>
    withDeadline(
      done => {
        const check = () => {
          if (useStore.getState().apiReachable === false) done();
        };
        check();
        return useStore.subscribe(check);
      },
      () =>
        `the device holds the API reachable: ${String(
          useStore.getState().apiReachable,
        )}`,
    ),
  );
}

/**
 * The API, which the device had found down, answers again, as the breaker's
 * probe reports it to the resync.
 */
export async function apiBecameReachable(): Promise<void> {
  act(() => {
    useStore.setState({ apiReachable: false });
    useStore.setState({ apiReachable: true });
  });
  await settled();
}

/**
 * What the device does once the API can be reached again: its queue replays
 * what waits, and what the answers change renders.
 */
export async function queueDrained(): Promise<void> {
  await act(() => drainQueue());
  await settled();
}

/** Resolves once the store has read what the device persisted. */
function storeHydrated(): Promise<void> {
  return new Promise(resolve => {
    if (useStore.getState().isHydrated) {
      resolve();
      return;
    }
    const stop = useStore.subscribe(
      state => state.isHydrated,
      isHydrated => {
        if (!isHydrated) return;
        stop();
        resolve();
      },
    );
  });
}

/** A client over `link` alone, none of the app's links before it. */
function bareClient(seed: readonly Seed[], link: ApolloLink): ApolloClient {
  seedDevice(...seed);
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  return new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link,
  });
}

// The host's, as its core start hands them over (`App.tsx`). Under
// `jest.setup.js`'s navigation mock the ref follows no container, so every
// query counts as shown. Loaded at first use.
const resyncHost = (): ResyncHost | true => {
  const { navigationRef } = jest.requireActual<
    typeof import('#services/NavigationService')
  >('#services/NavigationService');
  if (!('addListener' in navigationRef)) return true;
  return {
    onNavigation: listener => navigationRef.addListener('state', listener),
    scopeOnScreen: jest.requireActual<
      typeof import('#navigation/homeTabOnScreen')
    >('#navigation/homeTabOnScreen').homeTabOnScreen,
  };
};

// Loaded at first use, so a suite whose device runs no feed never loads it.
const changeFeed = {
  get useChangeFeed() {
    return jest.requireActual<typeof import('#hooks/apollo/useChangeFeed')>(
      '#hooks/apollo/useChangeFeed',
    ).useChangeFeed;
  },
};

/** What the app mounts for a signed-in person's feed. */
function ChangeFeed({ userId }: { userId: string }) {
  changeFeed.useChangeFeed(userId);
  return null;
}

/** The feed runs while someone is signed in, as the app mounts it. */
function SignedInFeed() {
  const userId = useUserId();
  return userId ? <ChangeFeed userId={userId} /> : null;
}

/**
 * The device's feed is about to run against `link`'s server, which answers
 * the reach the device holds until the test states it.
 */
function prepareFeed(link: ApolloLink): void {
  const server = PlainEdgeServer.serving(link);
  if (!server) {
    throw new Error(
      "A device's feed runs against an EdgeServer: pass its link",
    );
  }
  answerHeldReach(server);
}

/** The device's client over `link`, its replica holding `seed`. */
function deviceSetUp({
  seed = [],
  link = new EdgeServer().link,
  buildFlags,
  realLinks = false,
  feed = false,
  resync = false,
  storeOpens = true,
  refreshes = false,
  layout,
}: DeviceSetup) {
  rendered = true;
  if (layout) laysOut(layout);
  else measuresAt();
  if (buildFlags) {
    overrideBuildFlags(buildFlags);
    flagsStated = true;
  }
  const appClient = realLinks || feed || resync || !storeOpens || refreshes;
  const client = appClient
    ? deviceClient({
        seed,
        server: { link },
        resync: resync && resyncHost(),
        storeOpens,
        refreshes,
      })
    : bareClient(seed, link);
  trackFragmentReaders(client);
  deviceClients.push(client);
  if (feed) prepareFeed(link);
  return { client, appClient, wrapper: providersOver(client, feed) };
}

/** The device's providers over `client`, with its feed where it runs one. */
function providersOver(client: ApolloClient, feed: boolean) {
  return ({ children }: { children: ReactNode }) => (
    <ApolloProvider client={client}>
      {feed ? <SignedInFeed /> : null}
      {children}
    </ApolloProvider>
  );
}

/** The device's providers over `link`, its replica holding `seed`. */
function deviceWrapper(setup: DeviceSetup) {
  return deviceSetUp(setup).wrapper;
}

type Provider = ComponentType<{ children: ReactNode }>;

/** The device's providers, with `Within` inside them. */
function deviceWrapperAround(setup: DeviceSetup, Within: Provider): Provider {
  const Device = deviceWrapper(setup);
  return ({ children }) => (
    <Device>
      <Within>{children}</Within>
    </Device>
  );
}

/**
 * `render` on a device: the in-memory replica holds the seeds, and the client
 * sends to the link given (by default, a server that answers nothing). No
 * operation is mocked; what renders reads what the device holds.
 */
export function renderOnDevice(
  ui: ReactElement,
  {
    seed,
    link,
    buildFlags,
    realLinks,
    feed = false,
    resync,
    storeOpens,
    refreshes,
    layout,
    ...options
  }: DeviceOptions = {},
) {
  const device = deviceSetUp({
    seed,
    link,
    buildFlags,
    realLinks,
    feed,
    resync,
    storeOpens,
    refreshes,
    layout,
  });
  const view = render(ui, { ...options, wrapper: device.wrapper });
  return Object.assign(view, {
    /**
     * The app is killed and opened again (`relaunch`): `ui` renders anew
     * over the new launch's client, read through `screen`, with nothing seeded.
     */
    relaunch: async (): Promise<void> => {
      if (!device.appClient) {
        throw new Error(
          "A relaunch rebuilds the app's client: render with `realLinks`",
        );
      }
      view.unmount();
      const client = await act(() => relaunch());
      trackFragmentReaders(client);
      deviceClients = [
        ...deviceClients.filter(each => each !== device.client),
        client,
      ];
      device.client = client;
      render(ui, { ...options, wrapper: providersOver(client, feed) });
      await settled();
    },
  });
}

/**
 * `renderHook` on a device, as `renderOnDevice` renders a component; a hook
 * that takes props is handed `initialProps`, then each `rerender`'s, and one
 * read from a context renders `within` its provider.
 */
export function renderHookOnDevice<T, P>(
  hook: (props: P) => T,
  {
    initialProps,
    within,
    ...setup
  }: DeviceSetup & { initialProps?: P; within?: Provider } = {},
) {
  const wrapper = within
    ? deviceWrapperAround(setup, within)
    : deviceWrapper(setup);
  return renderHook(hook, { wrapper, initialProps });
}
