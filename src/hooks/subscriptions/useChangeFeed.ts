import { useEffect } from 'react';
import { useSubscription } from '@apollo/client/react';
import {
  FeedPokesDocument,
  type FeedPokesSubscription,
} from '#apollo/feed/feed.generated';
import { feedEngine } from '#apollo/feed/feedEngine';
import { positionOf } from '#apollo/feed/feedPositions';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useSubscriptionTransportRecovery } from './useSubscriptionTransportRecovery';

const FEED_KINDS: SyncScopeKind[] = [
  SyncScopeKind.ShoppingList,
  SyncScopeKind.Pantry,
  SyncScopeKind.Home,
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
      if (data.data) feedEngine.receivePoke(data.data.mySyncPokes);
    },
  });
  useSubscriptionTransportRecovery(FeedPokesDocument, pokes, false);
}

/**
 * Whether the feed keeps this scope current, so an event for it is the feed's
 * to apply. A position a launch restored claims the scope too.
 */
export const feedKeeps = (scopeId: string): boolean =>
  positionOf(scopeId) !== undefined;
