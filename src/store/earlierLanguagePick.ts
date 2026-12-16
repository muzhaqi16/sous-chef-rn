import { changeLanguage } from '#i18n';
import { requirePlatform } from '#platform/install';
import { logger } from '#utils/environment';

/**
 * A blob written before the phone kept the app's language may still hold the
 * person's pick, until the next write leaves it out. Android takes it as the
 * per-app language, as its guide advises for an app moving its own picker
 * over; iOS lets no app set its language, so there the phone's applies.
 */
export function handOffEarlierLanguagePick(stored: unknown): void {
  if (typeof stored !== 'object' || stored === null || !('language' in stored))
    return;
  const { language } = stored;
  if (typeof language !== 'string') return;
  const appLanguage = requirePlatform('appLanguage');
  if (!appLanguage.setsInApp) return;
  appLanguage.set(language);
  // The phone reports its new language a moment later, with no event.
  changeLanguage(language).catch((error: unknown) =>
    logger.warn('Applying the earlier language pick failed', error),
  );
}
