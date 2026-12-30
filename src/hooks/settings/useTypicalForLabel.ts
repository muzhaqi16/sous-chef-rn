import type { NamedItem } from '#domain/items/itemNames';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useTranslation } from '#i18n';

/** Titles nutrition that is typical of `food`, by its name in the app's language. */
export function useTypicalForLabel(): (food: NamedItem) => string {
  const { t } = useTranslation('common');
  const nameOf = useCatalogName();
  return food => t('labels.typicalFor', { concept: nameOf(food) });
}
