import { ApolloClient } from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import type { DocumentNode } from 'graphql';
import type { OperationVariables } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { completeMockedResponse } from '#/test-utils/apolloMockProvider';
import { landListSeed } from '#/test-utils/scopeRowSeed';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import {
  DeleteNotificationDocument,
  MarkNotificationAsReadDocument,
} from '#features/notifications/graphql/notificationMutations.generated';
import { BulkDeleteNotificationsDocument } from '#features/notifications/graphql/bulkNotificationMutations.generated';
import { ErrorCode, NotificationStatus } from '#graphql/generated/schemaTypes';
import { QueueManager } from '#apollo/offlineQueue/queueManager';
import type { LocalInputs } from '#replica/pendingWrite';
import { heldReplicaWrites } from '#replica/heldReplica';
import { heldRow } from '#replica/useRow';
import { NOTIFICATION_TABLE } from '#entities/account/accountRows.generated';

const heldNotification = (id: string) => heldRow(NOTIFICATION_TABLE, id);

/**
 * A notification action queued offline replays its own document through a real
 * client, and what the server answers is what the rows end on.
 */

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

// The document's selection is completed from the SDL, as the server answers it.
const replayClient = (
  query: DocumentNode,
  data: Record<string, unknown>,
): ApolloClient => {
  const response: MockLink.MockedResponse = {
    request: { query, variables: () => true },
    result: { data },
  };
  const client = new ApolloClient({
    cache: makeCache(),
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink([completeMockedResponse(response)]),
  });
  attachReplicaForSeeds(client.cache);
  return client;
};

/** A write made offline: shown at once, then queued under its own id. */
const madeOffline = (
  document: DocumentNode,
  variables: OperationVariables,
  inputs: LocalInputs = {},
) => {
  heldReplicaWrites()?.begin({
    id: 'write-1',
    operationName: operationNameOf(document),
    document,
    variables,
    inputs,
  });
  return makeQueuedMutation({
    ...queuedMutationFor(document),
    variables,
    pendingWrite: { id: 'write-1', inputs },
  });
};

beforeEach(() => {
  openReplicaForSeeds();
  landListSeed([
    { __typename: 'Notification', id: 'n1', status: NotificationStatus.Sent },
    { __typename: 'Notification', id: 'n2', status: NotificationStatus.Read },
  ]);
});

afterEach(() => {
  dropReplicaForSeeds();
  mockClient = null;
});

describe('a queued notification delete', () => {
  it('keeps the notification gone once replayed', async () => {
    mockClient = replayClient(DeleteNotificationDocument, {
      deleteNotification: { __typename: 'DeleteNotificationPayload' },
    });
    const entry = madeOffline(DeleteNotificationDocument, {
      input: { id: 'n1' },
    });

    await new QueueManager()['executeMutation'](entry);

    expect(heldNotification('n1')).toBeNull();
    expect(heldNotification('n2')).not.toBeNull();
  });

  it('keeps a cleared batch gone once replayed', async () => {
    mockClient = replayClient(BulkDeleteNotificationsDocument, {
      bulkDeleteNotifications: {
        __typename: 'BulkDeleteNotificationsPayload',
        summary: { __typename: 'BulkSummary' },
      },
    });
    const entry = madeOffline(BulkDeleteNotificationsDocument, {
      input: { ids: ['n1', 'n2'] },
    });

    await new QueueManager()['executeMutation'](entry);

    expect(heldNotification('n1')).toBeNull();
    expect(heldNotification('n2')).toBeNull();
  });
});

describe('a queued mark-read of a notification deleted elsewhere', () => {
  it('removes the row and reports nothing', async () => {
    mockClient = replayClient(MarkNotificationAsReadDocument, {
      markNotificationAsRead: {
        __typename: 'NotFoundError',
        code: ErrorCode.NotFound,
      },
    });
    const manager = new QueueManager();
    const failureHandler = jest.fn();
    manager.setFailureHandler(failureHandler);
    const entry = madeOffline(
      MarkNotificationAsReadDocument,
      { input: { id: 'n1' } },
      { now: '2026-12-04T09:00:00Z' },
    );

    const result = await manager['processMutation'](entry);

    expect(result.success).toBe(true);
    expect(failureHandler).not.toHaveBeenCalled();
    expect(heldNotification('n1')).toBeNull();
  });
});

describe('a queued mark-read replayed later', () => {
  it('ends on the row the server answered', async () => {
    mockClient = replayClient(MarkNotificationAsReadDocument, {
      markNotificationAsRead: {
        __typename: 'MarkNotificationAsReadPayload',
        notification: {
          __typename: 'Notification',
          id: 'n1',
          status: NotificationStatus.Read,
          readAt: '2026-12-04T10:00:00Z',
        },
      },
    });
    const entry = madeOffline(
      MarkNotificationAsReadDocument,
      { input: { id: 'n1' } },
      { now: '2026-12-04T09:00:00Z' },
    );
    expect(heldNotification('n1')?.readAt).toBe('2026-12-04T09:00:00Z');

    await new QueueManager()['executeMutation'](entry);

    expect(heldNotification('n1')).toMatchObject({
      status: NotificationStatus.Read,
      readAt: '2026-12-04T10:00:00Z',
    });
  });
});
