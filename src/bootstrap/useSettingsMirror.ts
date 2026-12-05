import { useEffect } from 'react';
import { useAccountRow } from '#entities/user/accountRow';
import { useStore } from '#store';
import { useUser } from '#store/useAppStore';
import { mirroredFrom } from '#domain/serverSettings';

/**
 * Mirrors the account's settings into the store whenever its row changes, so a
 * change made on another device reaches this one. Mounted once per session.
 */
export function useSettingsMirror(): void {
  const user = useUser();
  const settings = useAccountRow(user?.id ?? null)?.settings;
  useEffect(() => {
    if (settings) useStore.getState().mirrorSettings(mirroredFrom(settings));
  }, [settings]);
}
