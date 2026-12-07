/** A home's pantry, where its food is kept; one of a home's is its default. */
export interface Pantry {
  readonly id: string;
  readonly homeId: string;
  readonly name: string;
  readonly isDefault: boolean;
}

/** What a new pantry starts with; its create mints the id. */
export interface NewPantry {
  readonly homeId: string;
  readonly name: string;
  readonly description?: string;
  /** Makes it its home's default; a home's first pantry is that anyway. */
  readonly isDefault?: boolean;
  readonly tags?: readonly string[];
}
