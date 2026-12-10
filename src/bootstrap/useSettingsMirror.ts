import { useEffect } from 'react';
import { useAccountRow } from '#entities/account/accountRow';
import { mirrorSettings } from '#store/accessors';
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
    if (settings) mirrorSettings(mirroredFrom(settings));
  }, [settings]);
}
