import { useEffect } from 'react';
import { useSubscription } from '@apollo/client/react';
import {
  FeedPokesDocument,
  type FeedPokesSubscription,
} from '#apollo/feed/feed.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { SettledWorkType, SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  announceWorkSettled,
  type SettledWork,
} from '#services/subscriptions/settledWork';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { reportSubscriptionError } from '#utils/subscriptionErrorHandler';
import { useSubscriptionTransportRecovery } from './useSubscriptionTransportRecovery';

const WORK_KINDS: Record<SettledWorkType, SettledWork['kind']> = {
  [SettledWorkType.ReceiptParse]: 'receiptParse',
  [SettledWorkType.RecipeCapture]: 'recipeCapture',
};

const settledWorkOf = (work: {
  type: SettledWorkType;
  id: string;
}): SettledWork => ({ kind: WORK_KINDS[work.type], id: work.id });

const FEED_KINDS: SyncScopeKind[] = [
  SyncScopeKind.ShoppingList,
  SyncScopeKind.Pantry,
  SyncScopeKind.Home,
  SyncScopeKind.MealPlan,
  SyncScopeKind.MealTemplate,
  SyncScopeKind.User,
  SyncScopeKind.Recipe,
];

/**
 * Runs the change feed for the signed-in person. A poke holds no row and a lost
 * one only delays a pull, so it stays uncached and the connection is what
 * guarantees a catch-up.
 */
export function useChangeFeed(userId: string): void {
  useEffect(() => {
    feedEngine.start(FEED_KINDS);
    return () => feedEngine.stop();
  }, [userId]);

  const pokes = useSubscription<FeedPokesSubscription>(FeedPokesDocument, {
    variables: { kinds: FEED_KINDS },
    fetchPolicy: 'no-cache',
    onData: ({ data }) => {
      if (!data.data) return;
      const poke = data.data.mySyncPokes;
      if (poke.work) announceWorkSettled(settledWorkOf(poke.work));
      else feedEngine.receivePoke(poke);
    },
    // Transport churn is recovered below; any other failure leaves the device
    // without live updates, so it is reported.
    onError: error => {
      reportSubscriptionError(operationNameOf(FeedPokesDocument), error);
    },
  });
  useSubscriptionTransportRecovery(FeedPokesDocument, pokes, false);
}
