/**
 * Water, salt, pepper, a cooking oil, sugar and flour, as recipe lines name
 * them: the API's list (`docs/api/offline-sync.md` § `recipe-coverage`).
 */
const BASICS: ReadonlySet<string> = new Set([
  'water',
  'cold water',
  'warm water',
  'hot water',
  'ice water',
  'ice',
  'ice cubes',
  'salt',
  'kosher salt',
  'sea salt',
  'coarse salt',
  'coarse sea salt',
  'flaky sea salt',
  'table salt',
  'pepper',
  'black pepper',
  'ground pepper',
  'ground black pepper',
  'coarse ground pepper',
  'coarsely ground pepper',
  'cracked pepper',
  'freshly cracked pepper',
  'salt and pepper',
  'salt pepper',
  'salt and pepper to season',
  'salt and ground pepper',
  'salt and freshly ground black pepper',
  'kosher salt and pepper',
  'sea salt and pepper',
  'sea salt and freshly cracked pepper',
  'coarse salt and ground pepper',
  'oil',
  'cooking oil',
  'olive oil',
  'virgin olive oil',
  'extra virgin olive oil',
  'vegetable oil',
  'canola oil',
  'cooking spray',
  'nonstick cooking spray',
  'sugar',
  'granulated sugar',
  'white sugar',
  'flour',
  'all purpose flour',
  'ap flour',
  'plain flour',
]);

/** A name as the list spells it: lower case, anything but a letter or digit as one space. */
const spelled = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * Whether a recipe line names food a cook is taken to have, which nobody
 * enters. "Pepper" is two foods: linked to Peppers, it is the vegetable.
 */
export function isPantryBasic({
  name,
  item,
}: {
  readonly name: string;
  readonly item: { readonly name: string } | null;
}): boolean {
  const asked = spelled(name);
  if (!BASICS.has(asked)) return false;
  return asked !== 'pepper' || !item || BASICS.has(spelled(item.name));
}
