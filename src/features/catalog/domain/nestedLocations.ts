import type { StorageLocation } from '#entities/storageLocation/domain/storageLocation';

/** A location, and how many others it sits inside. */
export interface NestedLocation {
  location: StorageLocation;
  depth: number;
}

/**
 * Every location with those inside it right after it, siblings in their own
 * order. One whose parent isn't held stands on its own.
 */
export function nestLocations(
  locations: readonly StorageLocation[],
): NestedLocation[] {
  const held = new Set(locations.map(({ id }) => id));
  const inside = (parentId: string | null, depth: number): NestedLocation[] =>
    locations
      .filter(({ parentLocation }) =>
        parentLocation && held.has(parentLocation.id)
          ? parentLocation.id === parentId
          : parentId === null,
      )
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .flatMap(location => [
        { location, depth },
        ...inside(location.id, depth + 1),
      ]);
  return inside(null, 0);
}

/** Where the location `id` can go: not in itself, nor in one inside it. */
export function possibleParents(
  locations: readonly StorageLocation[],
  id: string,
): StorageLocation[] {
  const taken = new Set([id]);
  for (const { location } of nestLocations(locations)) {
    if (location.parentLocation && taken.has(location.parentLocation.id)) {
      taken.add(location.id);
    }
  }
  return locations.filter(location => !taken.has(location.id));
}
