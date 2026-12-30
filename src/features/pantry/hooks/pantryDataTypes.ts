/** How many rows each chip of the pantry's filter shows. */
export interface LocationCounts {
  all: number;
  /** Foods there is none of. */
  outOfStock: number;
  fridge: number;
  freezer: number;
  pantry: number;
  /** Items with no storage state chosen — not the same as shelf-stable. */
  unassigned: number;
  // Custom storage location counts are added dynamically
  [key: string]: number;
}
