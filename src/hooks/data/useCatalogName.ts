import type { NamedItem } from '#domain/items/itemNames';
import { useResolvedLanguage } from '#i18n';

export type CatalogNameOf = (item: NamedItem) => string;

/**
 * Names a catalog item in the app's language, else by its own name. The API
 * answers every language's name to everyone, so a switch asks for nothing.
 */
export function useCatalogName(): CatalogNameOf {
  const language = useResolvedLanguage();
  return ({ name, displayNames }) =>
    displayNames.find(entry => entry.language === language)?.text ?? name;
}
