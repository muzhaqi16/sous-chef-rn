/**
 * The one text match for a list search, the API's pantry search rule
 * (`PantryItemFilters.search`): every typed word is in one of the texts, in any
 * order. A term with no letters or digits matches as typed.
 */
export const matchesEveryWord = (
  texts: ReadonlyArray<string | null | undefined>,
  term: string,
): boolean => {
  const needle = term.trim().toLowerCase();
  if (!needle) return true;
  const haystacks = texts.flatMap(text => (text ? [text.toLowerCase()] : []));
  const words = needle.match(/[\p{L}\p{N}]+/gu) ?? [needle];
  return words.every(word => haystacks.some(text => text.includes(word)));
};

export const shoppingListItemSearch = <
  T extends { itemName?: string | null; category?: string | null },
>(
  item: T,
  query: string,
): boolean => matchesEveryWord([item.itemName, item.category], query);

export const pantryItemSearch = <T extends { itemName?: string | null }>(
  item: T,
  query: string,
): boolean => matchesEveryWord([item.itemName], query);
