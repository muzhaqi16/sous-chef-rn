/** What a category classifies. */
export type CategoryKind =
  | 'CUISINE'
  | 'CUSTOM'
  | 'DIETARY'
  | 'GENERAL'
  | 'MEAL_TYPE'
  | 'STORAGE'
  | 'SYSTEM';

/** A category a picker offers, and the device keeps to offer offline. */
export interface Category {
  readonly id: string;
  readonly name: string;
  readonly type: CategoryKind;
  /** Its icon's name, never a link; null when it has none. */
  readonly icon: string | null;
}

const asTyped = (name: string) => name.trim().toLocaleLowerCase();

/** The category a typed name is, whatever its capitals. */
export const categoryNamed = <TCategory extends { readonly name: string }>(
  categories: readonly TCategory[],
  name: string,
): TCategory | undefined =>
  categories.find(category => asTyped(category.name) === asTyped(name));
