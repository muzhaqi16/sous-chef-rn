import type { LocationInUse } from '#features/catalog/domain/nestedLocations';
import type { Translate } from '#i18n/types';

/** Why the location `name` cannot be deleted, and what to do about it. */
export function locationInUseText(
  inUse: LocationInUse,
  name: string,
  t: Translate<'catalog'>,
): { title: string; body: string } {
  if (inUse.why === 'default') {
    return {
      title: t('storageLocations.cantDeleteDefaultTitle'),
      body: t('storageLocations.cantDeleteDefaultMessage'),
    };
  }
  const { items, runOut, locations } = inUse;
  const held = [
    ...(items > 0 ? [t('labels.itemCount', { count: items })] : []),
    ...(runOut > 0
      ? [t('storageLocations.runOutCount', { count: runOut })]
      : []),
    ...(locations > 0
      ? [
          t(
            locations === 1
              ? 'storageLocations.subLocationSingular'
              : 'storageLocations.subLocationPlural',
            { count: locations },
          ),
        ]
      : []),
  ];
  return {
    title: t('storageLocations.cantDeleteTitle'),
    body: t('storageLocations.cantDeleteWithItems', {
      name,
      description: held.join(' & '),
    }),
  };
}
