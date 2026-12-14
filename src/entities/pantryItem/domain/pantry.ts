/** A home's pantry, where its food is kept; one of a home's is its default. */
export interface Pantry {
  readonly id: string;
  readonly homeId: string;
  readonly name: string;
  readonly isDefault: boolean;
}

/** A pantry as its settings show it, with the note kept on it. */
export interface PantryDetails extends Pantry {
  readonly description: string | null;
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
