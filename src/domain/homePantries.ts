interface PantryNode {
  id: string;
  isDefault: boolean;
}

/** The pantry a home opens on: its default, else its first. */
export const defaultPantryOf = <P extends PantryNode>(
  home: { pantries: readonly P[] } | null | undefined,
): P | undefined => {
  const pantries = home?.pantries ?? [];
  return pantries.find(p => p.isDefault) ?? pantries[0];
};
