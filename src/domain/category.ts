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
