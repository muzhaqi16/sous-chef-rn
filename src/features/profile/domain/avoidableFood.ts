/** A catalog food the person can avoid, as the avoid search lists it. */
export interface AvoidableFood {
  readonly id: string;
  readonly name: string;
  /** Where the catalog files it; null where it files it nowhere. */
  readonly category: string | null;
  /** Its photo at a row's size; null for none. */
  readonly photoUrl: string | null;
}
