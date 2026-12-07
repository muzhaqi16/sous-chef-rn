/**
 * The app's own client over a fake API: its whole link chain (offline read,
 * answer ordering, held field, queue, auth, error, retry) in front of an
 * `EdgeServer`'s link, registered as the app's client, its replica holding the
 * seeds. Its subscriptions ride the app's socket link, dialling the server's
 * `WebSocket`. A relaunch opens the app again over what the device stored. It
 * loads in node with nothing React Native installed, and after each test it
 * undoes what it started.
 */
import { ApolloLink, type ApolloClient } from '@apollo/client';
import { Kind, OperationTypeNode } from 'graphql';
import * as graphqlWs from 'graphql-ws';
import { Observable } from 'rxjs';
import type { connectResyncSources } from '#apollo/refetchEvents';
import type { RowDatabase } from '#platform/ports';
import { useStore } from '#store';
import { attachReplicaForSeeds } from '../listRowSeed';
import { memoryLifecycle } from '../memoryPlatform';
import { EdgeServer } from './edgeServer';
import { openedByLaunch, seedDevice, type Seed } from './seed';

/** What a host hands its resync sources: how it navigates, and what it shows. */
export type ResyncHost = NonNullable<
  Parameters<typeof connectResyncSources>[1]
>;

export interface DeviceClientOptions {
  /** What the device holds before the test reads it. */
  seed?: readonly Seed[];
  /** The API the client sends to: an `EdgeServer`, or what offers its link. */
  server?: { readonly link: ApolloLink };
  /**
   * Its resync sources connect, as the host's core start connects them, so an
   * app foreground or the API coming back re-reads what is shown: with the
   * host's navigation and the scope it shows, where given. Opt-in.
   */
  resync?: boolean | ResyncHost;
  /**
   * The device's store opens at launch. False: the launch's first open fails,
   * as a device whose store will not open, and the seeds hold only what lives
   * outside it (the session); trying again opens it.
   */
  storeOpens?: boolean;
  /**
   * The session refreshes as the app's does: the app's refresh runs where
   * jest.setup.js mocks it, and the session holds `DEVICE_REFRESH_TOKEN`.
   */
  refreshes?: boolean;
}

/** A session token that never expires, so no request waits on a refresh. */
const SESSION_TOKEN = 'e30.eyJleHAiOjQxMDI0NDQ4MDB9.device';

/** The refresh token a session holds when it refreshes (`refreshes`). */
export const DEVICE_REFRESH_TOKEN = 'device-refresh';

// Loaded at first use, so a suite that builds no device client never loads the
// app's client and its links.
const app = () => ({
  ...jest.requireActual<typeof import('#apollo/client')>('#apollo/client'),
  ...jest.requireActual<typeof import('#apollo/feed/feedRegistry')>(
    '#apollo/feed/feedRegistry',
  ),
  ...jest.requireActual<
    typeof import('#apollo/pendingWrites/localWriteRegistry')
  >('#apollo/pendingWrites/localWriteRegistry'),
  ...jest.requireActual<typeof import('#apollo/pendingWrites/pendingWrites')>(
    '#apollo/pendingWrites/pendingWrites',
  ),
  ...jest.requireActual<typeof import('#platform/install')>(
    '#platform/install',
  ),
  ...jest.requireActual<typeof import('#replica/localReplica')>(
    '#replica/localReplica',
  ),
  ...jest.requireActual<typeof import('#replica/replicaStatus')>(
    '#replica/replicaStatus',
  ),
  ...jest.requireActual<typeof import('#replica/feedPositions')>(
    '#replica/feedPositions',
  ),
  ...jest.requireActual<typeof import('#apollo/clientRegistry')>(
    '#apollo/clientRegistry',
  ),
  ...jest.requireActual<typeof import('#apollo/feed/feedEngine')>(
    '#apollo/feed/feedEngine',
  ),
  ...jest.requireActual<typeof import('#apollo/links/apiHealthProbe')>(
    '#apollo/links/apiHealthProbe',
  ),
  ...jest.requireActual<typeof import('#apollo/links/apiReachabilityBreaker')>(
    '#apollo/links/apiReachabilityBreaker',
  ),
  ...jest.requireActual<typeof import('#apollo/links/wsLink')>(
    '#apollo/links/wsLink',
  ),
  ...jest.requireActual<
    typeof import('#apollo/offline/ApolloCachePersistence')
  >('#apollo/offline/ApolloCachePersistence'),
  ...jest.requireActual<
    typeof import('#apollo/offlineQueue/queueFailureHandler')
  >('#apollo/offlineQueue/queueFailureHandler'),
  ...jest.requireActual<typeof import('#apollo/offlineQueue/queueManager')>(
    '#apollo/offlineQueue/queueManager',
  ),
  ...jest.requireActual<typeof import('#apollo/offlineQueue/queueStore')>(
    '#apollo/offlineQueue/queueStore',
  ),
  ...jest.requireActual<typeof import('#apollo/refetchEvents')>(
    '#apollo/refetchEvents',
  ),
  ...jest.requireActual<typeof import('#store/apolloResetBridge')>(
    '#store/apolloResetBridge',
  ),
  ...jest.requireActual<typeof import('#store/tokenRefreshBridge')>(
    '#store/tokenRefreshBridge',
  ),
});

type DeviceState = Pick<
  ReturnType<typeof useStore.getState>,
  'isOnline' | 'apiReachable' | 'accessToken' | 'refreshToken'
>;

let built: ApolloClient[] = [];
/** What this test's launch was given, for a relaunch to open the same app. */
let launched: {
  server: { readonly link: ApolloLink };
  resync: boolean | ResyncHost;
} | null = null;
let disconnects: Array<() => void> = [];
/** Whether a test's client dials the server's socket, set back after it. */
let socketSet = false;
/** What the app's project mocks graphql-ws's client with, put back after. */
let wsClientMock:
  | { implementation: typeof graphqlWs.createClient | undefined }
  | undefined;

/**
 * The app's Jest project mocks graphql-ws (`__mocks__/graphql-ws.js`), so no
 * test dials by accident; a device client dials its server with the library.
 */
function dialWithGraphqlWs(): void {
  const { createClient } = graphqlWs;
  if (!jest.isMockFunction(createClient) || wsClientMock) return;
  wsClientMock = { implementation: createClient.getMockImplementation() };
  createClient.mockImplementation(
    jest.requireActual<typeof graphqlWs>('graphql-ws').createClient,
  );
}

function stopDialling(): void {
  const { createClient } = graphqlWs;
  if (!jest.isMockFunction(createClient) || !wsClientMock) return;
  if (wsClientMock.implementation) {
    createClient.mockImplementation(wsClientMock.implementation);
  } else {
    createClient.mockReset();
  }
  wsClientMock = undefined;
}

/** The device's store as this test's device opens and removes it. */
let store: {
  open: jest.SpiedFunction<RowDatabase['open']>;
  remove: jest.SpiedFunction<RowDatabase['remove']>;
} | null = null;

/**
 * Watches the installed store's opens and removals, the first open of the
 * replica's failing where it `fails`; the port stays the installed one.
 */
function watchStore(fails: boolean): void {
  if (store) return;
  const { REPLICA_DATABASE, requirePlatform } = app();
  const port = requirePlatform('rowDatabase');
  const open = port.open.bind(port);
  let failing = fails;
  store = {
    open: jest.spyOn(port, 'open').mockImplementation(name => {
      if (failing && name === REPLICA_DATABASE) {
        failing = false;
        throw new Error(`${name} did not open on this device`);
      }
      return open(name);
    }),
    remove: jest.spyOn(port, 'remove'),
  };
}

/**
 * How often this test's device opened its store and removed it: a launch
 * opens it once, trying again after a failed open twice, a reset removes it.
 */
export function deviceStore(): { opens: number; removed: number } {
  const { REPLICA_DATABASE } = app();
  const of = (calls: ReadonlyArray<readonly unknown[]> = []) =>
    calls.filter(([name]) => name === REPLICA_DATABASE).length;
  return {
    opens: of(store?.open.mock.calls),
    removed: of(store?.remove.mock.calls),
  };
}

/** The reads sent and not yet answered, each with what ends it. */
const unanswered = new Set<() => void>();
let fetchBefore: typeof globalThis.fetch | undefined;
let atStart: DeviceState | undefined;

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string => {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
};

/** The servers this test's devices reach; `/health` is up while each is. */
let healthOf: EdgeServer[] = [];

/**
 * The API's `/health` answers that it is up, so a request the server refuses
 * leaves the breaker closed, until a server goes down (`health('down')`);
 * any other fetch fails, naming its URL.
 */
function answerHealth(healthUrl: string, edge: EdgeServer | undefined): void {
  if (edge) healthOf.push(edge);
  if (fetchBefore !== undefined) return;
  fetchBefore = globalThis.fetch;
  globalThis.fetch = input => {
    const url = urlOf(input);
    if (url !== healthUrl) {
      return Promise.reject(
        new Error(`The device fetched ${url}, which no test answers`),
      );
    }
    return Promise.resolve(
      healthOf.every(server => server.isUp)
        ? new Response('{"status":"ok"}', { status: 200 })
        : new Response('{"status":"down"}', { status: 503 }),
    );
  };
}

const isOperation =
  (type: OperationTypeNode) =>
  (operation: ApolloLink.Operation): boolean =>
    operation.query.definitions.some(
      definition =>
        definition.kind === Kind.OPERATION_DEFINITION &&
        definition.operation === type,
    );

const isWrite = isOperation(OperationTypeNode.MUTATION);
const isSubscription = isOperation(OperationTypeNode.SUBSCRIPTION);

/**
 * `link`, where a read still unanswered as its test ends fails then, as the
 * process ending ends it, so nothing waits on it into the next test (a pass of
 * the feed). A write is left to the queue.
 */
function endingWithTheTest(link: ApolloLink): ApolloLink {
  const reads = new ApolloLink(
    (operation, forward) =>
      new Observable(observer => {
        const end = () => {
          observer.error(
            new Error(
              `${operation.operationName} was unanswered as its test ended`,
            ),
          );
        };
        if (!isWrite(operation)) unanswered.add(end);
        const subscription = forward(operation).subscribe({
          next: value => {
            observer.next(value);
          },
          error: (error: unknown) => {
            unanswered.delete(end);
            observer.error(error);
          },
          complete: () => {
            unanswered.delete(end);
            observer.complete();
          },
        });
        return () => {
          unanswered.delete(end);
          subscription.unsubscribe();
        };
      }),
  );
  return ApolloLink.from([reads, link]);
}

/**
 * The app's client, as its host builds it, sending to `server`: its replica
 * holds `seed`, and a person a seed signed in has a session whose queue is
 * theirs. One built in a test is gone after it.
 */
export function deviceClient({
  seed = [],
  server = new EdgeServer(),
  resync = false,
  storeOpens = true,
  refreshes = false,
}: DeviceClientOptions = {}): ApolloClient {
  watchStore(!storeOpens);
  if (storeOpens) {
    seedDevice(...seed);
  } else {
    // The store is the launch's to open: what lands in it waits for it.
    for (const each of seed) each.land();
  }
  // The client restores the replica into the first cache a process builds;
  // each test's device is a launch of its own.
  const client = launch(server, resync, opened => {
    if (storeOpens) attachReplicaForSeeds(opened.cache);
    else launchRestores(opened);
  });
  if (refreshes) {
    refreshAsTheAppDoes();
    const { user, refreshToken } = useStore.getState();
    if (user && !refreshToken) {
      useStore.setState({ refreshToken: DEVICE_REFRESH_TOKEN });
    }
  }
  return client;
}

type RefreshModule = typeof import('#apollo/links/refreshToken');

/** Puts back the mocks `refreshAsTheAppDoes` delegated; null while none is. */
let refreshRestored: (() => void) | null = null;

/**
 * Each mock jest.setup.js stands in for the refresh module calls the module's
 * own export, so the bridge, the auth link and the socket refresh as the app
 * does, from a refresh state each test starts clear.
 */
function refreshAsTheAppDoes(): void {
  if (refreshRestored) return;
  const own = jest.requireActual<RefreshModule>('#apollo/links/refreshToken');
  const stood = jest.requireMock<RefreshModule>('#apollo/links/refreshToken');
  const restores = [
    delegate(stood.attemptTokenRefresh, own.attemptTokenRefresh),
    delegate(stood.proactiveTokenRefresh, own.proactiveTokenRefresh),
    delegate(stood.getRefreshState, own.getRefreshState),
    delegate(stood.clearRefreshState, own.clearRefreshState),
  ];
  refreshRestored = () => {
    for (const restore of restores) restore();
    own.clearRefreshState();
  };
}

/** `stand` calls `own` until the returned restore puts its own body back. */
function delegate<A extends unknown[], R>(
  stand: (...args: A) => R,
  own: (...args: A) => R,
): () => void {
  const mock = jest.mocked(stand);
  const before = mock.getMockImplementation();
  mock.mockImplementation(own);
  return () => {
    if (before) mock.mockImplementation(before);
    else mock.mockReset();
  };
}

/**
 * The app is killed and opened again: only what the device stored is left,
 * its saved cache, its replica's file and its queue. A cache save still owed
 * is lost, as a kill loses it (a move to the background writes it). The app's
 * store keeps its state, as a launch reads a session back. Returns the client
 * the new launch builds, sending to the same server.
 */
export async function relaunch(): Promise<ApolloClient> {
  if (!launched) {
    throw new Error('A relaunch follows a launch: build a deviceClient first');
  }
  const { server, resync } = launched;
  await endProcess();
  if (memoryLifecycle().current() !== 'active') {
    memoryLifecycle().moveTo('active');
  }
  return launch(server, resync, client => {
    openedByLaunch();
    app().restoreLaunch(client.cache);
  });
}

/** The process ends: what it held in memory goes, what it stored stays. */
async function endProcess(): Promise<void> {
  const {
    apiReachabilityBreaker,
    apolloCachePersistence,
    cancelProactiveRefresh,
    clearApolloClient,
    clearPositions,
    disposeWebSocket,
    enableAutoReconnect,
    endReplicaProcess,
    feedEngine,
    pendingWritesOf,
    queueManager,
    queueStore,
  } = app();
  apolloCachePersistence.cancel();
  for (const disconnect of disconnects) disconnect();
  disconnects = [];
  for (const client of built) client.refetchEventManager?.disconnect();
  for (const end of [...unanswered]) end();
  if (socketSet) {
    disposeWebSocket();
    enableAutoReconnect();
  }
  feedEngine.stop();
  queueManager.cancelPendingDrain();
  await queueManager.whenIdle();
  queueManager.releaseDrainHold();
  queueManager.forgetSessionState();
  queueStore.invalidateCache();
  // Let go while the replica they show is still open.
  for (const client of built) pendingWritesOf(client.cache).setReplica(null);
  clearPositions();
  endReplicaProcess();
  apiReachabilityBreaker.reset();
  cancelProactiveRefresh();
  clearApolloClient();
}

/**
 * Builds the app's client as its host does, sending to `server`, restored by
 * `restores`; a person signed in has a session whose queue is theirs.
 */
function launch(
  server: { readonly link: ApolloLink },
  resync: boolean | ResyncHost,
  restores: (client: ApolloClient) => void,
): ApolloClient {
  const {
    connectResyncSources,
    createApolloClient,
    getHealthUrl,
    queueManager,
    registerQueueFailureHandler,
    setWebSocketTransport,
    wsLink,
  } = app();
  launched = { server, resync };
  const edge = EdgeServer.serving(server.link);
  answerHealth(getHealthUrl(), edge);
  const requests = endingWithTheTest(server.link);
  if (edge) {
    dialWithGraphqlWs();
    // The host's seam (`webSocket`), set on the module the transport rides.
    // No keep-alive ping: a test's socket stays open on its own.
    setWebSocketTransport({ webSocketImpl: edge.WebSocket, keepAliveMs: 0 });
    socketSet = true;
  }
  const client = createApolloClient({
    transport: edge
      ? ApolloLink.split(isSubscription, wsLink, requests)
      : requests,
  });
  restores(client);
  built.push(client);
  const { user, accessToken } = useStore.getState();
  if (user) {
    if (!accessToken) useStore.setState({ accessToken: SESSION_TOKEN });
    queueManager.onSessionToken(user.id);
  }
  // As the core starts: a refused replay is kept for the person.
  registerQueueFailureHandler();
  if (resync) {
    disconnects.push(
      connectResyncSources(client, resync === true ? undefined : resync),
    );
  }
  return client;
}

/** Launch's restore step, as `createApolloClient` runs it for a process. */
function launchRestores(client: ApolloClient): void {
  const {
    REPLICA_SCOPES,
    ROW_MUTATORS,
    replicaStatus,
    restoreReplica,
    showReplicaIn,
  } = app();
  openedByLaunch();
  if (replicaStatus() !== 'unopened') return;
  restoreReplica(REPLICA_SCOPES, ROW_MUTATORS, showReplicaIn(client.cache));
}

/**
 * Replays what the device's queue holds, as it does once the API can be
 * reached again; resolves once the pass has ended.
 */
export const drainQueue = (): Promise<void> => app().queueManager.whenIdle();

beforeEach(() => {
  const { isOnline, apiReachable, accessToken, refreshToken } =
    useStore.getState();
  atStart = { isOnline, apiReachable, accessToken, refreshToken };
});

// Its own hooks run after the seeds' (they load first), so nothing here reads
// the replica: with the session's token gone, no drain replays into it.
afterEach(async () => {
  launched = null;
  if (built.length === 0 || !atStart) return;
  const ended = built;
  built = [];
  const {
    apiReachabilityBreaker,
    apolloCachePersistence,
    cancelProactiveRefresh,
    clearApolloClient,
    clearApolloResetBridge,
    clearTokenRefreshBridge,
    disposeWebSocket,
    enableAutoReconnect,
    feedEngine,
    queueManager,
    queueStore,
    setWebSocketTransport,
  } = app();
  for (const disconnect of disconnects) disconnect();
  disconnects = [];
  store?.open.mockRestore();
  store?.remove.mockRestore();
  store = null;
  for (const client of ended) client.refetchEventManager?.disconnect();
  for (const end of [...unanswered]) end();
  if (socketSet) {
    // As a session end drops it, then the transport a launch dials with.
    disposeWebSocket();
    stopDialling();
    setWebSocketTransport({ webSocketImpl: globalThis.WebSocket });
    enableAutoReconnect();
    socketSet = false;
  }
  await feedEngine.whenSettled();
  useStore.setState({
    accessToken: atStart.accessToken,
    refreshToken: atStart.refreshToken,
    isOnline: atStart.isOnline,
  });
  await queueManager.whenIdle();
  queueManager.releaseDrainHold();
  queueManager.forgetSessionState();
  queueStore.clearAllQueues();
  queueStore.clearCurrentUserId();
  // Online again first, so closing the circuit leaves no banner pending.
  apiReachabilityBreaker.reset();
  useStore.setState({ apiReachable: atStart.apiReachable });
  apolloCachePersistence.clear();
  cancelProactiveRefresh();
  refreshRestored?.();
  refreshRestored = null;
  clearTokenRefreshBridge();
  clearApolloResetBridge();
  clearApolloClient();
  if (fetchBefore !== undefined) globalThis.fetch = fetchBefore;
  fetchBefore = undefined;
  healthOf = [];
});
