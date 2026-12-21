import { useEffect } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useAccountRow } from '#entities/account/accountRow';
import { recordAppLanguage } from '#entities/account/accountData';
import { onLanguageChanged } from '#i18n';
import { useAccountUser } from '#store/useAppStore';

/**
 * Records the app's language on the account once the device holds its
 * settings, and again whenever the language changes. Each device keeps its
 * own, so a language recorded from another device is not followed. Mounted
 * once per session.
 */
export function useRecordAppLanguage(): void {
  const userId = useAccountUser()?.id ?? null;
  const holdsSettings = !!useAccountRow(userId)?.settings;
  const client = useApolloClient();
  useEffect(() => {
    if (!userId || !holdsSettings) return;
    const record = () => recordAppLanguage(client, userId);
    record();
    return onLanguageChanged(record);
  }, [userId, holdsSettings, client]);
}
