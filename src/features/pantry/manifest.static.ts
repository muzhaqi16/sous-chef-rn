import type { StaticFeatureManifest } from '#features/staticTypes';
import type { Translations } from '#i18n/localeTypes';
import en from './locales/en.json';
import es from './locales/es.json';
import it from './locales/it.json';
import sq from './locales/sq.json';

const locales = { en, es, it, sq };

export const pantryStaticFeature = {
  id: 'pantry',
  locales: locales satisfies Translations<typeof locales>,
  pushRoute: {
    category: 'PANTRY',
    tab: 'Pantry',
    screen: 'PantryMain',
  },
} satisfies StaticFeatureManifest;
