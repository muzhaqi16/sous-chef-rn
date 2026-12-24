import { useEffect } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { ReachChange, ReachedScope } from '#apollo/feed/types';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useTranslation, type TranslationKey } from '#i18n';
import { toastService } from '#services/toastService';

const ANNOUNCED: readonly {
  kind: SyncScopeKind;
  gained: TranslationKey<'profile'>;
  dropped: TranslationKey<'profile'>;
}[] = [
  {
    kind: SyncScopeKind.ShoppingList,
    gained: 'accountEvents.addedToShoppingList',
    dropped: 'accountEvents.shoppingListNoLongerShared',
  },
  {
    kind: SyncScopeKind.Home,
    gained: 'accountEvents.addedToHome',
    dropped: 'accountEvents.homeNoLongerShared',
  },
];

// A reached scope's kind is the feed's string.
const includes = (scopes: readonly ReachedScope[], kind: string) =>
  scopes.some(scope => scope.kind === kind);

/** The messages a reach change made on another device earns, once per kind. */
const messagesOf = ({
  gained,
  dropped,
}: ReachChange): TranslationKey<'profile'>[] =>
  ANNOUNCED.flatMap(each => [
    ...(includes(gained, each.kind) ? [each.gained] : []),
    ...(includes(dropped, each.kind) ? [each.dropped] : []),
  ]);

/**
 * Tells the person a shopping list or home was shared with them, or stopped
 * being shared, when someone else or another of their devices changed it. The
 * copy names no actor: the poke does not say who acted.
 */
export function useReachAnnouncements(): void {
  const { t } = useTranslation('profile');
  useEffect(
    () =>
      feedEngine.onReachChanged(change => {
        for (const key of messagesOf(change)) toastService.info(t(key));
      }),
    [t],
  );
}
