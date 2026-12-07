import { ApolloClient, ApolloLink } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import {
  clearApolloClient,
  registerApolloClient,
} from '#apollo/clientRegistry';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { OfflineLimitsDocument } from '#apollo/offlineQueue/offlineLimits.generated';
import { registerQueueFailureHandler } from '#apollo/offlineQueue/queueFailureHandler';
import { createQueueLink } from '#apollo/offlineQueue/queueLink';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { sendLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { UpdateBrandListDocument } from '#features/profile/hooks/useBrandLists.generated';
import { updateBrandListWrite } from '#features/profile/offline/localWrites';
import type { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { attachReplicaForSeeds } from '../listRowSeed';
import type { EdgeServer } from './renderOnDevice';
import { openDevice } from './seed';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Past it, a queued write first asks the server how long it may replay. */
const PROMISED_WINDOW_DAYS = 30;

/** A change the person made on the device: one brand list's fields. */
export interface MadeChange {
  /** The list changed; a list the device holds names the change. */
  listId: string;
  /** What changed; the list switched off unless stated. */
  fields?: { name?: string; enabled?: boolean };
}

export interface RefusedChange extends MadeChange {
  /** The code the server refused its replay with. */
  code: TopLevelErrorCode;
  /** How long ago it was made; one past the replay window is never replayed. */
  madeDaysAgo?: number;
}

/** The device's client with its queue in front of `server`, as the app's. */
let device: { client: ApolloClient; server: EdgeServer } | null = null;
let tokenBefore: string | null = null;

function deviceOver(server: EdgeServer): ApolloClient {
  if (device) {
    if (device.server !== server) {
      throw new Error('A test sends its writes to one server');
    }
    return device.client;
  }
  const { user, accessToken } = useStore.getState();
  if (!user) throw new Error('Sign someone in before they make a change');
  openDevice();
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: ApolloLink.from([createQueueLink(), server.link]),
  });
  registerApolloClient(client);
  registerQueueFailureHandler();
  tokenBefore = accessToken;
  // A replay needs a session: the signed-in person's, with a token.
  if (!accessToken) useStore.setState({ accessToken: 'device-token' });
  queueStore.setCurrentUserId(user.id);
  device = { client, server };
  return client;
}

/** Sends the change from the device, through its local write and queue. */
async function make(
  client: ApolloClient,
  { listId, fields = { enabled: false } }: MadeChange,
): Promise<void> {
  await sendLocalWrite(
    client.cache,
    updateBrandListWrite,
    { input: { id: listId, ...fields } },
    write => client.mutate({ mutation: UpdateBrandListDocument, ...write }),
    { fallback: '', present: 'none' },
    { entity: { __typename: 'BrandList', id: listId }, fields },
  );
}

/**
 * A change the transport never delivered: it waits in the queue, its rows
 * showing it. Nothing replays it unless the test drains the queue.
 */
export async function aWaitingWrite(
  server: EdgeServer,
  change: MadeChange,
): Promise<void> {
  const client = deviceOver(server);
  server.fails(
    UpdateBrandListDocument,
    new NetworkRequestError('Network request failed'),
    { times: 1 },
  );
  await make(client, change);
}

/**
 * A change queued while the transport failed, whose replay the server refused
 * with `code`, or that waited past the replay window: kept, not saved, for the
 * person to retry or discard. The server refuses every later replay too.
 */
export async function aRefusedWrite(
  server: EdgeServer,
  { code, madeDaysAgo = 0, ...change }: RefusedChange,
): Promise<void> {
  const client = deviceOver(server);
  server.fails(
    UpdateBrandListDocument,
    new NetworkRequestError('Network request failed'),
    { times: 1 },
  );
  const madeAt = Date.now() - madeDaysAgo * DAY_MS;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(madeAt);
  try {
    await make(client, change);
  } finally {
    clock.mockRestore();
  }
  server.fails(UpdateBrandListDocument, {
    message: code,
    extensions: { code },
  });
  if (madeDaysAgo > PROMISED_WINDOW_DAYS) {
    server.answers(OfflineLimitsDocument, {
      offlineLimits: { replayWindowDays: 90 },
    });
  }
  await queueManager.whenIdle();
}

// A pass the test started ends first; with no token, none starts.
afterEach(async () => {
  if (!device) return;
  device = null;
  useStore.setState({ accessToken: null });
  await queueManager.whenIdle();
  queueStore.clearAllQueues();
  queueStore.clearCurrentUserId();
  clearApolloClient();
  useStore.setState({ accessToken: tokenBefore });
  tokenBefore = null;
});
