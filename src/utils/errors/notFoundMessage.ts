import { isTranslationKey, t } from '#i18n';

/** The copy for a write refused because a record it names does not exist. */
export function getNotFoundMessage(resource?: string | null): string {
  // The server names the resource by its type, which is copy only where the
  // table has a name for it.
  const resourceKey = `errors.resourceNames.${resource ?? ''}`;
  return isTranslationKey(resourceKey, 'common')
    ? t('errors.notFoundResource', { resource: t(resourceKey) })
    : t('errors.notFoundGeneric');
}
