import 'i18next';
import type { Namespaces, TranslationResources } from './localeTypes';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    fallbackNS: 'common';
    resources: Namespaces & { translation: TranslationResources };
  }
}
