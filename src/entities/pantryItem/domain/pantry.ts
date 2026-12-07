/** A home's pantry, where its food is kept; one of a home's is its default. */
export interface Pantry {
  readonly id: string;
  readonly homeId: string;
  readonly name: string;
  readonly isDefault: boolean;
}
