import { useResolvedLanguage } from '#i18n';

/** A catalog item's names: its own, and one in each other language it has one in. */
interface NamedItem {
  readonly name: string;
  readonly displayNamesConnection: {
    readonly edges: ReadonlyArray<{
      readonly node: { readonly language: string; readonly text: string };
    }>;
  };
}

export type CatalogNameOf = (item: NamedItem) => string;

/**
 * Names a catalog item in the app's language, else by its own name. The API
 * answers every language's name to everyone, so a switch asks for nothing.
 */
export function useCatalogName(): CatalogNameOf {
  const language = useResolvedLanguage();
  return ({ name, displayNamesConnection }) =>
    displayNamesConnection.edges.find(({ node }) => node.language === language)
      ?.node.text ?? name;
}
