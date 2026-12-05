import React, { useEffect } from 'react';
import { useDataPreloading } from '#hooks/data/useDataPreloading';
import {
  useOfflineTabPreloading,
  type WarmTarget,
} from './useOfflineTabPreloading';
import { useNotificationsOnLaunch } from '#features/notifications/hooks/useNotificationsOnLaunch';
import { useUpdateUser, useUser } from '#store/useAppStore';
import { useAccountRow } from '#entities/user/accountRow';
import { useBudgetAndPricesCarryOver } from '#features/profile/hooks/useBudgetAndPricesCarryOver';
import { usePricePrompt } from '#features/shoppingList/hooks/usePricePrompt';
import { useSettingsMirror } from './useSettingsMirror';

interface CoreDataProviderProps {
  children: React.ReactNode;
  /** What the host adds to the warm-up, for reads its own screens own. */
  warmTargets?: readonly WarmTarget[];
}

/**
 * Warms reference data (units, …) and pending invitations into the cache once
 * authenticated, so adding an item has no loading state and works offline.
 * Must sit inside `ApolloProvider` but ABOVE navigation, or the warm-up starts
 * after the screens that need it.
 */
export const CoreDataProvider: React.FC<CoreDataProviderProps> = ({
  children,
  warmTargets,
}) => {
  const user = useUser();
  const updateUser = useUpdateUser();

  // Preload units and other reference data when authenticated
  // The hook handles authentication checking internally
  useDataPreloading();

  // Warm the sibling tabs' first-screen queries so a tab the user has not
  // opened is still usable offline. `lazy: true` keeps them unmounted; only
  // their data is fetched, on the idle queue.
  useOfflineTabPreloading(warmTargets);

  // Load all unread notifications on startup via notificationsConnection
  // Re-queries on foreground to catch missed events (reconnect proxy)
  useNotificationsOnLaunch(user?.id);

  // The account's settings, mirrored for the first paint of the next launch.
  useSettingsMirror();
  useBudgetAndPricesCarryOver();
  usePricePrompt();

  // The store's copy of the profile follows the account's row, which the feed
  // keeps current (a picture changed on another device included).
  const profile = useAccountRow(user?.id ?? null)?.profile;
  useEffect(() => {
    if (profile) {
      updateUser({
        firstName: profile.firstName ?? undefined,
        lastName: profile.lastName ?? undefined,
        name: profile.displayName ?? undefined,
        profilePicture: profile.avatar ?? undefined,
      });
    }
  }, [profile, updateUser]);

  // Return children immediately - preloading happens in background
  return <>{children}</>;
};
