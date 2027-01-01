import { requireApolloClient } from '#apollo/clientRegistry';
import { feedEngine } from '#apollo/feed/feedEngine';
import {
  queueManager,
  type DrainedBy,
} from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { nameOfChange } from '#apollo/offlineQueue/changeName';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { safeEvict } from '#apollo/utils/cacheUpdaters';
import { toastService } from '#services/toastService';
import { errorService } from '#services/errorService';
import { isTranslationKey, t } from '#i18n';
import { logger } from '#utils/environment';
import {
  QUEUE_FULL_CODE,
  type FailedMutationInfo,
  type QueueError,
  type UnfollowedChange,
} from '#apollo/offlineQueue/types';

let openChangesNotSaved: (() => void) | undefined;

/** A host's way to the list of changes not saved, for the toast to offer. */
export function setChangesNotSavedOpener(open: () => void): void {
  openChangesNotSaved = open;
}

/**
 * Takes a change the server will not take off the screen, as the queue keeps no
 * pre-change snapshot: a create's row goes, an update's entity is read back
 * from the server. The change stays for the person to retry or discard, unless
 * its flow has a retry of its own or asked for the refusal.
 */
export function handleQueueFailure(info: FailedMutationInfo): void {
  const {
    mutationId,
    entityType,
    entityId,
    subjectType,
    operationName,
    error,
  } = info;

  logger.warn(
    `Queue: withdrawing locally-applied ${operationName} after permanent failure`,
    { entityType, entityId, code: error.code, type: error.type },
  );

  const pendingWrites = pendingWritesOf(requireApolloClient().cache);
  const kept = pendingWrites.keepsRefusal(operationName);
  if (info.pendingWriteId) {
    pendingWrites.refuse(info.pendingWriteId, {
      variables: info.variables,
      field: error.field,
    });
  } else {
    withdrawLocalChange(info);
  }

  if (pendingWrites.isAnswer(operationName, info.variables, error.code)) {
    queueStore.removeMutation(mutationId);
    scheduleReread();
    return;
  }

  // The app's own words: `error.message` is written for developers and can
  // carry operation names and identifiers. A conflict gets its own sentence.
  const resource = entityType ?? subjectType;
  const queued = queueStore.getMutation(mutationId);
  toastService.error(
    withdrawalMessage(
      error,
      resource,
      kept,
      queued ? nameOfChange(queued) : undefined,
    ),
    kept && openChangesNotSaved
      ? { action: { label: t('labels.open'), onPress: openChangesNotSaved } }
      : undefined,
  );

  if (kept) {
    queueStore.markRefused(mutationId, error, {
      resource: resource ?? undefined,
    });
  } else {
    queueStore.removeMutation(mutationId);
  }

  scheduleReread();
}

/** A write with no local write registered changed the cache itself. */
function withdrawLocalChange({
  entityType,
  entityId,
}: FailedMutationInfo): void {
  if (entityType && entityId) {
    safeEvict(requireApolloClient().cache, entityType, entityId);
  }
}

let rereadScheduled = false;
let rereadOwed = false;

/** Queued work the reread would overwrite: pending, or parked for re-auth. */
function hasQueuedWork(): boolean {
  const userId = queueStore.getCurrentUserId();
  if (!userId) return false;
  const { pending, authErrors } = queueStore.getQueueStats(userId);
  return pending > 0 || authErrors > 0;
}

function reread(): Promise<unknown> {
  rereadOwed = false;
  return requireApolloClient()
    .refetchQueries({ include: 'active' })
    .catch((rereadError: unknown) => {
      errorService.reportError(rereadError, {
        operation: 'Re-read after a queue withdrawal',
      });
    });
}

/**
 * One network-only read of the screens once the queue drains: run while a
 * write is still queued, it would put the server's older value over it.
 */
function scheduleReread(): void {
  if (rereadScheduled) return;
  rereadScheduled = true;
  queueManager
    .whenIdle()
    .then(() => {
      rereadScheduled = false;
      if (hasQueuedWork()) {
        rereadOwed = true;
        return;
      }
      return reread();
    })
    .catch((rereadError: unknown) => {
      rereadScheduled = false;
      errorService.reportError(rereadError, {
        operation: 'Re-read after a queue withdrawal',
      });
    });
}

/** The queue emptied: run the reread a withdrawal left owed. */
function onQueueDrained(by: DrainedBy): void {
  if (rereadOwed && !hasQueuedWork()) void reread();
  // A pull that settled the last writes is mid-pass and holds what they changed.
  if (by === 'replay') feedEngine.catchUp();
}

/** Resolves the withdrawal toast, naming the entity where the map knows it. */
function withdrawalMessage(
  { type, code }: QueueError,
  entityType: string | null,
  kept: boolean,
  name: string | undefined,
): string {
  // A persisted entry's typename; only the loaded copy knows which have a name.
  const resourceKey = `errors.resourceNames.${entityType ?? ''}`;
  const resource = isTranslationKey(resourceKey, 'common')
    ? t(resourceKey)
    : null;

  if (code === QUEUE_FULL_CODE) return t('errors.queueFull');
  if (kept && name) {
    return type === 'conflict'
      ? t('errors.queuedClashKeptNamed', { name })
      : t('errors.queuedChangeKeptNamed', { name });
  }
  if (kept) {
    if (type === 'conflict') {
      return resource
        ? t('errors.queuedClashKeptResource', { resource })
        : t('errors.queuedClashKept');
    }
    return resource
      ? t('errors.queuedChangeKeptResource', { resource })
      : t('errors.queuedChangeKept');
  }
  if (type === 'conflict') {
    return resource
      ? t('errors.queuedChangeOverwrittenResource', { resource })
      : t('errors.queuedChangeOverwritten');
  }
  return resource
    ? t('errors.queuedChangeRejectedResource', { resource })
    : t('errors.queuedChangeRejected');
}

/**
 * What the person made merged into an entry already there, which their removal
 * or change since doesn't reach: it is on screen, and they should know why.
 */
function handleMergedRowKept(
  entityType: string | null,
  unfollowed: UnfollowedChange,
): void {
  const resourceKey = `errors.resourceNames.${entityType ?? ''}`;
  const resource = isTranslationKey(resourceKey, 'common')
    ? t(resourceKey)
    : null;
  const removal = unfollowed === 'removal';
  if (resource) {
    toastService.info(
      removal
        ? t('errors.queuedRemovalKeptResource', { resource })
        : t('errors.queuedChangeMergedResource', { resource }),
    );
    return;
  }
  toastService.info(
    removal ? t('errors.queuedRemovalKept') : t('errors.queuedChangeMerged'),
  );
}

/**
 * The ONE registration of {@link handleQueueFailure}, from `useCoreStartup`.
 * `setFailureHandler` is last-write-wins, and effects run after imports, so a
 * second registration at module scope elsewhere would silently be dead.
 */
export function registerQueueFailureHandler(): void {
  queueManager.setFailureHandler(handleQueueFailure);
  queueManager.setMergedRowKeptHandler(handleMergedRowKept);
  queueManager.setDrainedHandler(onQueueDrained);
}
