import React, { useEffect } from 'react';
import { useUpdateUser, useUser } from '#store/useAppStore';
import { useAccountRow } from '#entities/account/accountRow';
import { usePricePrompt } from '#features/shoppingList/hooks/usePricePrompt';
import { useSettingsMirror } from './useSettingsMirror';
import { useRecordAppLanguage } from './useRecordAppLanguage';

interface CoreDataProviderProps {
  children: React.ReactNode;
}

/**
 * The account's settings mirror and price prompts, the app's language recorded
 * on the account, and the store's copy of the profile. Must sit inside `ApolloProvider` but ABOVE navigation.
 */
export const CoreDataProvider: React.FC<CoreDataProviderProps> = ({
  children,
}) => {
  const user = useUser();
  const updateUser = useUpdateUser();

  // The account's settings, mirrored for the first paint of the next launch.
  useSettingsMirror();
  useRecordAppLanguage();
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

  return <>{children}</>;
};
