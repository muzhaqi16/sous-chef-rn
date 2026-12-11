import { Kind, type DocumentNode } from 'graphql';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { QueueStatus } from '#apollo/offlineQueue/types';
import type { QueuedMutation } from '#apollo/offlineQueue/types';

/**
 * Fixtures for the offline queue's replay path, shared by the kernel's
 * dispatcher test and each feature's sync-builder test.
 */

/** Build a test QueuedMutation. */
export function makeQueuedMutation(
  overrides: Partial<QueuedMutation> = {},
): QueuedMutation {
  return {
    id: `mut-${Math.random().toString(36).slice(2, 8)}`,
    userId: 'user-1',
    operationName: 'TestMutation',
    mutation: { kind: Kind.DOCUMENT, definitions: [] },
    variables: {},
    status: QueueStatus.PENDING,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    retryCount: 0,
    maxRetries: 3,
    requiresAuth: true,
    ...overrides,
  };
}

/** A fixture's operation fields, named by the document the app really sends. */
export function queuedMutationFor(
  document: DocumentNode,
  overrides: Partial<QueuedMutation> = {},
): Pick<QueuedMutation, 'operationName' | 'mutation'> &
  Partial<QueuedMutation> {
  return {
    operationName: operationNameOf(document),
    mutation: document,
    ...overrides,
  };
}
