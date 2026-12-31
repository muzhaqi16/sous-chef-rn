/** A catalog food the person can put on one of their lists, as a search lists it. */
export interface CatalogFood {
  readonly id: string;
  readonly name: string;
  /** Where the catalog files it; null where it files it nowhere. */
  readonly category: string | null;
  /** Its photo at a row's size; null for none. */
  readonly photoUrl: string | null;
}
