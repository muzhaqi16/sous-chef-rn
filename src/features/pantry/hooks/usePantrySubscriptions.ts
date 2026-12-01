/**
 * The event carries the envelope plus the changed entity's id only —
 * subscriptions are validated against depth 5, which no fragment spread fits
 * under. Handlers read values back via `PantryItemsForEvents` and friends, and
 * only where needed: never for a self-echo, a delete, or an unheld row.
 */

import { useSubscription } from '@apollo/client/react';
import { useSelectedPantryId } from '#store/useAppStore';
import { useFeedKeeps } from '#hooks/subscriptions/useChangeFeed';
import {
  PantryEventsDocument,
  type PantryEventsSubscription,
} from '#features/pantry/graphql/pantry.generated';
import { PantryItem_ListedFragmentDoc } from '#features/pantry/cache/pantryItemListed.generated';
import {
  PantryItemsForEventsDocument,
  PantrySummaryForEventDocument,
  UsePantrySubscriptions_PantryItemFragmentDoc,
  type UsePantrySubscriptions_PantryItemFragment,
} from './usePantrySubscriptions.generated';
import { subscriptionService } from '#services/subscriptions/SubscriptionService';
import { fetchEventEntity } from '#services/subscriptions/fetchEventEntity';
import { batchedEventRead } from '#services/subscriptions/batchedEventRead';
import { isSelfEcho } from '#services/subscriptions/isSelfEcho';
import {
  CacheStrategy,
  type SubscriptionApolloClient,
} from '#services/subscriptions/types';
import {
  MutationType,
  PantrySubtype,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import {
  createAddToParentConnectionUpdater,
  createRemoveFromParentConnectionUpdater,
  skipUnmatchedFilterVariants,
} from '#apollo/utils/cacheUpdaters';
import { logger } from '#utils/environment';
import { todayKey } from '#utils/dateUtils';
import { useSubscriptionTransportRecovery } from '#hooks/subscriptions/useSubscriptionTransportRecovery';
import { useEntitySubscriptionSkip } from '#hooks/subscriptions/useEntitySubscriptionSkip';

type PantryEventsPayload = PantryEventsSubscription['pantryEvents'];

// Takes a reference, never the read-back entity: `toReference(item, true)`
// merges what it is handed over the stored record, so a denormalized read would
// inline `item` / `unit` / `storageLocation` over their refs.
const addToPantryItemsConnection = createAddToParentConnectionUpdater<{
  __typename: 'PantryItem';
  id: string;
}>('Pantry', 'itemsConnection', 'PantryItem');

const removeFromPantryItemsConnection = createRemoveFromParentConnectionUpdater(
  'Pantry',
  'itemsConnection',
  'PantryItem',
);

const isAdd = (mutation: MutationType) =>
  mutation === MutationType.Created || mutation === MutationType.ItemAdded;

const isDelete = (mutation: MutationType) =>
  mutation === MutationType.Deleted || mutation === MutationType.ItemRemoved;

/** The row as the cache holds it; `null` when no complete copy is held. */
function readCachedItem(
  client: SubscriptionApolloClient,
  itemId: string,
): UsePantrySubscriptions_PantryItemFragment | null {
  return client.cache.readFragment<UsePantrySubscriptions_PantryItemFragment>({
    fragment: UsePantrySubscriptions_PantryItemFragmentDoc,
    fragmentName: 'usePantrySubscriptions_pantryItem',
    from: { __typename: 'PantryItem', id: itemId },
    optimistic: true,
  });
}

/**
 * A list holds this row, so an update to it is worth a round trip. Read through
 * the list's own fragment: the read-back's wider one is complete only once a
 * read-back or the detail has run, so a listed row would never refresh.
 */
function isItemListed(
  client: SubscriptionApolloClient,
  itemId: string,
): boolean {
  return (
    client.cache.readFragment({
      fragment: PantryItem_ListedFragmentDoc,
      fragmentName: 'pantryItem_listed',
      from: { __typename: 'PantryItem', id: itemId },
      optimistic: true,
    }) !== null
  );
}

/**
 * `Pantry.stats` is derived and never pushed: ITEM_CHANGED carries only the
 * item's id and PANTRY_UPDATED is pantry metadata. So every remote change
 * re-reads it; the values are aggregates, so the last read wins — coalesce.
 */
const SUMMARY_REFRESH_DELAY_MS = 400;
let summaryRefreshTimer: ReturnType<typeof setTimeout> | null = null;

function refreshPantrySummary(
  client: SubscriptionApolloClient,
  pantryId: string,
) {
  if (summaryRefreshTimer) clearTimeout(summaryRefreshTimer);
  summaryRefreshTimer = setTimeout(() => {
    summaryRefreshTimer = null;
    void fetchEventEntity(
      client,
      PantrySummaryForEventDocument,
      { id: pantryId, today: todayKey() },
      'Pantry',
    );
  }, SUMMARY_REFRESH_DELAY_MS);
}

const readPantryItems = batchedEventRead(async (client, ids) => {
  const data = await fetchEventEntity(
    client,
    PantryItemsForEventsDocument,
    { ids },
    'PantryItem',
  );
  // Only the rows are wanted: each burst names other ids, and the persisted
  // cache would otherwise keep every burst's list.
  client.cache.evict({
    id: 'ROOT_QUERY',
    fieldName: 'pantryItemsByIds',
    args: { ids },
  });
  return data ? data.pantryItemsByIds.map(item => item.id) : null;
});

async function handleItemChanged(
  payload: PantryEventsPayload,
  client: SubscriptionApolloClient,
) {
  if (payload.node.__typename !== 'PantryItem') return;

  const { pantryId } = payload;
  const itemId = payload.node.id;
  const mutation = payload.mutation;

  if (subscriptionService.isPendingDelete(itemId)) {
    if (__DEV__) {
      logger.debug(
        '⏭️ [Subscription] Skipping pantry echo for pending-delete',
        itemId,
      );
    }
    return;
  }

  // Any item change can move a count the header and tabs show.
  refreshPantrySummary(client, pantryId);

  // A delete needs no values — the id is the whole event.
  if (isDelete(mutation)) {
    removeFromPantryItemsConnection(client.cache, pantryId, itemId, {
      evictItem: true,
    });
    return;
  }

  // A merge folded `mergedIds` into the node: those rows are gone, and the
  // survivor, which took their stock, reads back below as an update.
  if (mutation === MutationType.Merged) {
    for (const mergedId of payload.mergedIds ?? []) {
      removeFromPantryItemsConnection(client.cache, pantryId, mergedId, {
        evictItem: true,
      });
    }
  }

  const add = isAdd(mutation);
  if (!add && !isItemListed(client, itemId)) return;

  // Offline, or deleted between the event and this read.
  if (!(await readPantryItems(client, itemId))) return;

  // Re-checked after the await: a local delete can start mid-read, and
  // re-adding the row the user just removed is worse than a missed update.
  if (subscriptionService.isPendingDelete(itemId)) return;

  // An update needs nothing further — the read-back normalized the new values.
  if (!add) return;

  const item = readCachedItem(client, itemId);
  if (!item) return;

  // Only the variants whose filters the row matches: `itemsConnection` is keyed
  // on `filters`, and a bare add drops a frozen row into the fridge tab.
  addToPantryItemsConnection(
    client.cache,
    pantryId,
    { __typename: 'PantryItem', id: itemId },
    {
      skipStoreField: skipUnmatchedFilterVariants({
        storageState: item.storageState,
        storageLocationId: item.storageLocation?.id ?? null,
        itemId: item.itemId,
      }),
    },
  );
}

/**
 * One consolidated `pantryEvents` stream carries every pantry-domain event,
 * discriminated by `subtype` (item changes, pantry/usage updates, low-stock and
 * expiration alerts). Keeping it to one stream holds the per-user concurrent-
 * subscription count under the server's cluster-wide cap.
 */
export function usePantrySubscriptions(userId?: string) {
  const selectedPantryId = useSelectedPantryId() ?? undefined;
  const feedKeeps = useFeedKeeps(SyncScopeKind.Pantry);
  const pantrySkip = useEntitySubscriptionSkip(
    PantryEventsDocument,
    selectedPantryId,
  );

  const eventHandlers = subscriptionService.register<PantryEventsPayload>({
    document: PantryEventsDocument,
    entityType: 'PantryItem',
    enableDeduplication: true,
    userId,
    cacheUpdateStrategy: CacheStrategy.NONE,
    enableLogging: true,
    entityId: selectedPantryId,
    customOnData: (
      payload: PantryEventsPayload,
      client: SubscriptionApolloClient,
    ) => {
      if (!selectedPantryId) return;

      // A reminder's own row changes no pantry row; the feed has the
      // notification that announces it.
      if (
        payload.subtype === PantrySubtype.ExpirationNotificationCreated ||
        payload.subtype === PantrySubtype.ExpirationActionTaken
      ) {
        return;
      }

      // Its next pull brings these rows and reads the counts again, and the
      // event writers count, so applying both would count a stack twice. Its
      // own write needs nothing either: the reply states the counts, and a
      // change the reply leaves out names no origin, so this device pulls it.
      if (feedKeeps(payload.pantryId)) return;

      // Keyed on the originating DEVICE: the mutation response already applied
      // this change here, and nowhere else — the same user's other devices
      // still need it. Without the feed, a write whose reply leaves out the
      // counts (`movePurchasedItemsToPantry`) is recounted here.
      if (isSelfEcho(payload, userId)) {
        if (payload.subtype === PantrySubtype.ItemChanged) {
          refreshPantrySummary(client, payload.pantryId);
        }
        if (__DEV__) {
          logger.debug('⏭️ [Subscription] Skipping pantry self-echo');
        }
        return;
      }

      switch (payload.subtype) {
        case PantrySubtype.ItemChanged:
          void handleItemChanged(payload, client);
          break;

        // An alert is a change to the item's `isLowStock` / `expiresOn` /
        // batch counts, which the event doesn't carry.
        case PantrySubtype.LowStockAlert:
        case PantrySubtype.ExpirationAlert:
        case PantrySubtype.WasteAlert:
          if (
            payload.node.__typename === 'PantryItem' &&
            isItemListed(client, payload.node.id)
          ) {
            void readPantryItems(client, payload.node.id);
          }
          break;

        // The same read-back carries the name and description. `Pantry.stats`
        // has a `mergeObjects` field policy, so it merges over GetPantry's.
        case PantrySubtype.PantryUpdated:
          refreshPantrySummary(client, payload.pantryId);
          break;

        case PantrySubtype.UsageChanged:
          if (__DEV__) {
            logger.debug(
              `📡 [Subscription] Pantry event: ${payload.subtype}`,
              payload.node.__typename,
            );
          }
          break;

        case PantrySubtype.ExpirationNotificationRead:
          break;
      }
    },
  });

  const pantryEvents = useSubscription(PantryEventsDocument, {
    // `skip` holds while there is no pantry, so the empty id is never sent.
    variables: { pantryId: selectedPantryId ?? '' },
    skip: pantrySkip,
    fetchPolicy: 'no-cache',
    ...eventHandlers,
  });
  useSubscriptionTransportRecovery(
    PantryEventsDocument,
    pantryEvents,
    pantrySkip,
  );
}
