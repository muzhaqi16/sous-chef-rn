/**
 * The app's own client over a fake API: its whole link chain (offline read,
 * answer ordering, held field, queue, auth, error, retry) in front of an
 * `EdgeServer`'s link, registered as the app's client, its replica holding the
 * seeds. Its subscriptions ride the app's socket link, dialling the server's
 * `WebSocket`. It loads in node with nothing React Native installed, and after
 * each test it undoes what it started.
 */
import { ApolloLink, type ApolloClient } from '@apollo/client';
import { Kind, OperationTypeNode } from 'graphql';
import * as graphqlWs from 'graphql-ws';
import { Observable } from 'rxjs';
import { useStore } from '#store';
import { attachReplicaForSeeds } from '../listRowSeed';
import { EdgeServer } from './edgeServer';
import { seedDevice, type Seed } from './seed';

export interface DeviceClientOptions {
  /** What the device holds before the test reads it. */
  seed?: readonly Seed[];
  /** The API the client sends to: an `EdgeServer`, or what offers its link. */
  server?: { readonly link: ApolloLink };
  /**
   * Its resync sources connect, as the host's core start connects them, so an
   * app foreground or the API coming back re-reads what is shown. Opt-in.
   */
  resync?: boolean;
}

/** A session token that never expires, so no request waits on a refresh. */
const SESSION_TOKEN = 'e30.eyJleHAiOjQxMDI0NDQ4MDB9.device';

// Loaded at first use, so a suite that builds no device client never loads the
// app's client and its links.
const app = () => ({
  ...jest.requireActual<typeof import('#apollo/client')>('#apollo/client'),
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
  'isOnline' | 'apiReachable' | 'accessToken'
>;

let built: ApolloClient[] = [];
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

/** The reads sent and not yet answered, each with what ends it. */
const unanswered = new Set<() => void>();
let fetchBefore: typeof globalThis.fetch | undefined;
let atStart: DeviceState | undefined;

const urlOf = (input: Parameters<typeof globalThis.fetch>[0]): string => {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
};

/**
 * The API's `/health` answers that it is up, so a request the server refuses
 * leaves the breaker closed; any other fetch fails, naming its URL.
 */
function answerHealth(healthUrl: string): void {
  if (fetchBefore !== undefined) return;
  fetchBefore = globalThis.fetch;
  globalThis.fetch = input => {
    const url = urlOf(input);
    return url === healthUrl
      ? Promise.resolve(new Response('{"status":"ok"}', { status: 200 }))
      : Promise.reject(
          new Error(`The device fetched ${url}, which no test answers`),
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
}: DeviceClientOptions = {}): ApolloClient {
  const {
    connectResyncSources,
    createApolloClient,
    getHealthUrl,
    queueManager,
    registerQueueFailureHandler,
    setWebSocketTransport,
    wsLink,
  } = app();
  seedDevice(...seed);
  answerHealth(getHealthUrl());
  const edge = EdgeServer.serving(server.link);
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
  // The client restores the replica into the first cache a process builds;
  // each test's device is a launch of its own.
  attachReplicaForSeeds(client.cache);
  built.push(client);
  const { user, accessToken } = useStore.getState();
  if (user) {
    if (!accessToken) useStore.setState({ accessToken: SESSION_TOKEN });
    queueManager.onSessionToken(user.id);
  }
  // As the core starts: a refused replay is kept for the person.
  registerQueueFailureHandler();
  if (resync) disconnects.push(connectResyncSources(client));
  return client;
}

/**
 * Replays what the device's queue holds, as it does once the API can be
 * reached again; resolves once the pass has ended.
 */
export const drainQueue = (): Promise<void> => app().queueManager.whenIdle();

beforeEach(() => {
  const { isOnline, apiReachable, accessToken } = useStore.getState();
  atStart = { isOnline, apiReachable, accessToken };
});

// Its own hooks run after the seeds' (they load first), so nothing here reads
// the replica: with the session's token gone, no drain replays into it.
afterEach(async () => {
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
  clearTokenRefreshBridge();
  clearApolloResetBridge();
  clearApolloClient();
  if (fetchBefore !== undefined) globalThis.fetch = fetchBefore;
  fetchBefore = undefined;
});
