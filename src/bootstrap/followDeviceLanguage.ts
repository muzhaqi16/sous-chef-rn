import { requirePlatform } from '#platform/install';
import { changeLanguage, deviceAppLanguage, getResolvedLanguage } from '#i18n';
import { logger } from '#utils/environment';

function show(language: string) {
  changeLanguage(language).catch((error: unknown) =>
    logger.warn('Following the phone language failed', error),
  );
}

/**
 * The app speaks the language the phone sets for it, else the phone's own:
 * from the start, before the first paint, and again on a return to the
 * foreground once it has changed, since Android keeps the app running through
 * a change in Settings, where iOS restarts it.
 */
export function followDeviceLanguage(): () => void {
  let followed = deviceAppLanguage();
  // Even `en`, the starting language: the cache may hold answers from a
  // launch in another.
  show(followed);
  return requirePlatform('appLifecycle').subscribe(state => {
    if (state !== 'active') return;
    // Compared with the phone's last language, not the app's: a pick handed
    // to Android shows before the phone reports it.
    const language = deviceAppLanguage();
    if (language === followed) return;
    followed = language;
    if (language !== getResolvedLanguage()) show(language);
  });
}
