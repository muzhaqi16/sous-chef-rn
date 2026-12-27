import { useSyncExternalStore } from 'react';
import { isPastSyncWindow, queueStore } from '#apollo/offlineQueue/queueStore';
import {
  deniesAccess,
  discardRefusedChange,
  namesNoRow,
  retryRefusedChange,
} from '#apollo/offlineQueue/refusedChanges';
import type { QueuedMutation } from '#apollo/offlineQueue/types';
import { nameOfChange } from '#apollo/offlineQueue/changeName';
import { isTranslationKey, useTranslation } from '#i18n';
import { formatQuantity } from '#utils/formatQuantity';
import { isRecord } from '#utils/isRecord';

export type NotSavedReason =
  | 'conflict'
  | 'expired'
  | 'forbidden'
  | 'gone'
  | 'refused';

export interface ChangeNotSaved {
  id: string;
  name: string;
  /** What the person entered, as far as it reads on its own. */
  entered: readonly string[];
  reason: NotSavedReason;
  canRetry: boolean;
}

/** Row fields that are not the person's words: stamps, positions and enums. */
const NOT_ENTERED: ReadonlySet<string> = new Set([
  'updatedAt',
  'quantityInput',
  'sortOrder',
  'itemName',
  'category',
  'priority',
  'storageState',
  'condition',
  'tags',
  'expiresOn',
]);

const subscribe = (onStoreChange: () => void) =>
  queueStore.subscribe(onStoreChange);

const getSnapshot = () => queueStore.getRefused();

const stringIn = (source: unknown, field: string): string | undefined => {
  if (!isRecord(source)) return undefined;
  const value = source[field];
  return typeof value === 'string' && value !== '' ? value : undefined;
};

/** The values a change stated, and the store it said its rows were bought at. */
function enteredIn({ fields, store }: Record<string, unknown>): string[] {
  return Object.entries({ ...(isRecord(fields) && fields), store }).flatMap(
    ([field, value]) => {
      if (NOT_ENTERED.has(field)) return [];
      if (typeof value === 'number') return [formatQuantity(value)];
      if (typeof value === 'string' && value !== '') return [value];
      const named = stringIn(value, 'name');
      return named ? [named] : [];
    },
  );
}

function reasonOf(entry: QueuedMutation): NotSavedReason {
  if (namesNoRow(entry.lastError)) return 'gone';
  if (deniesAccess(entry.lastError)) return 'forbidden';
  if (isPastSyncWindow(entry)) return 'expired';
  return entry.lastError?.type === 'conflict' ? 'conflict' : 'refused';
}

/** The changes the server would not take, and what the person can do with them. */
export function useChangesNotSaved() {
  const { t } = useTranslation('profile');
  const refused = useSyncExternalStore(subscribe, getSnapshot);

  const changes = refused.map((entry): ChangeNotSaved => {
    const resourceKey = `errors.resourceNames.${entry.refusedResource ?? ''}`;
    const reason = reasonOf(entry);
    return {
      id: entry.id,
      name:
        nameOfChange(entry) ??
        (isTranslationKey(resourceKey, 'profile')
          ? t(resourceKey)
          : t('changesNotSaved.aChange')),
      entered: enteredIn(entry.pendingWrite?.inputs ?? {}),
      reason,
      canRetry: reason === 'conflict' || reason === 'refused',
    };
  });

  return {
    changes,
    retry: retryRefusedChange,
    discard: discardRefusedChange,
  };
}

/** How many other changes wait for this one, and go where it goes. */
export const useChangesWaitingOn = (id: string): number =>
  useSyncExternalStore(subscribe, () => queueStore.getFollowerCount(id));
