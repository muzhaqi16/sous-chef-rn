/** A catalog item's names: its own, and one in each other language it has one in. */
export interface NamedItem {
  readonly name: string;
  /** Ordered by language. */
  readonly displayNames: ReadonlyArray<{
    readonly language: string;
    readonly text: string;
  }>;
}

/**
 * What an entry's name becomes when it moves to another item, as the API
 * decides it: the old item's own name the new one's own, its name in another
 * language the new one's in it. Any other name is the household's, and stays.
 */
export function nameAfterMove(
  entryName: string,
  from: NamedItem,
  to: NamedItem,
): string {
  if (entryName === from.name) return to.name;
  const languages = from.displayNames
    .filter(({ text }) => text === entryName)
    .map(({ language }) => language);
  if (languages.length === 0) return entryName;
  const counterpart = to.displayNames.find(({ language }) =>
    languages.includes(language),
  );
  return counterpart?.text ?? to.name;
}
