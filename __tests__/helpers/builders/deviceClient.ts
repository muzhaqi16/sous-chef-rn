/**
 * The app's own client over a fake API: its whole link chain (offline read,
 * answer ordering, held field, queue, auth, error, retry) in front of an
 * `EdgeServer`'s link, registered as the app's client, its replica holding the
 * seeds. It loads in node with nothing React Native installed, and after each
 * test it undoes what it started.
 */
import type { ApolloClient, ApolloLink } from '@apollo/client';
import { useStore } from '#store';
import { attachReplicaForSeeds } from '../listRowSeed';
import { EdgeServer } from './edgeServer';
import { seedDevice, type Seed } from './seed';

export interface DeviceClientOptions {
  /** What the device holds before the test reads it. */
  seed?: readonly Seed[];
  /** The API the client sends to: an `EdgeServer`, or what offers its link. */
  server?: { readonly link: ApolloLink };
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
  ...jest.requireActual<typeof import('#apollo/links/apiHealthProbe')>(
    '#apollo/links/apiHealthProbe',
  ),
  ...jest.requireActual<typeof import('#apollo/links/apiReachabilityBreaker')>(
    '#apollo/links/apiReachabilityBreaker',
  ),
  ...jest.requireActual<
    typeof import('#apollo/offline/ApolloCachePersistence')
  >('#apollo/offline/ApolloCachePersistence'),
  ...jest.requireActual<typeof import('#apollo/offlineQueue/queueManager')>(
    '#apollo/offlineQueue/queueManager',
  ),
  ...jest.requireActual<typeof import('#apollo/offlineQueue/queueStore')>(
    '#apollo/offlineQueue/queueStore',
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

/**
 * The app's client, as its host builds it, sending to `server`: its replica
 * holds `seed`, and a person a seed signed in has a session whose queue is
 * theirs. One built in a test is gone after it.
 */
export function deviceClient({
  seed = [],
  server = new EdgeServer(),
}: DeviceClientOptions = {}): ApolloClient {
  const { createApolloClient, getHealthUrl, queueManager } = app();
  seedDevice(...seed);
  answerHealth(getHealthUrl());
  const client = createApolloClient({ transport: server.link });
  // The client restores the replica into the first cache a process builds;
  // each test's device is a launch of its own.
  attachReplicaForSeeds(client.cache);
  built.push(client);
  const { user, accessToken } = useStore.getState();
  if (user) {
    if (!accessToken) useStore.setState({ accessToken: SESSION_TOKEN });
    queueManager.onSessionToken(user.id);
  }
  return client;
}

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
    queueManager,
    queueStore,
  } = app();
  for (const client of ended) client.refetchEventManager?.disconnect();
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
  clearApolloResetBridge();
  clearApolloClient();
  if (fetchBefore !== undefined) globalThis.fetch = fetchBefore;
  fetchBefore = undefined;
});
