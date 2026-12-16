import { changeLanguage, useResolvedLanguage } from '#i18n';
import { requirePlatform } from '#platform/install';
import { logger } from '#utils/environment';

/**
 * The app's language, which the phone keeps as its per-app language. Android
 * sets it from the app's picker; iOS sets it only on the app's page in
 * Settings, which the row opens. The session records it on the account
 * (`useRecordAppLanguage`).
 */
export function useLanguagePreference() {
  const language = useResolvedLanguage();
  const appLanguage = requirePlatform('appLanguage');
  return {
    language,
    picksInApp: appLanguage.setsInApp,
    selectLanguage: (tag: string) => {
      appLanguage.set(tag);
      changeLanguage(tag).catch((error: unknown) =>
        logger.warn('Switching the app language failed', error),
      );
    },
    openPhoneSettings: () => appLanguage.openSettings(),
  };
}
