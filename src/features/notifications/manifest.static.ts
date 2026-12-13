import type { StaticFeatureManifest } from '#features/staticTypes';
import type { Translations } from '#i18n/localeTypes';
import en from './locales/en.json';
import es from './locales/es.json';
import it from './locales/it.json';
import sq from './locales/sq.json';

const locales = { en, es, it, sq };

export const notificationsStaticFeature = {
  id: 'notifications',
  locales: locales satisfies Translations<typeof locales>,
} satisfies StaticFeatureManifest;
