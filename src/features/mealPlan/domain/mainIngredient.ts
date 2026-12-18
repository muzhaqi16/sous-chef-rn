import type { DishLine } from '#entities/recipe/domain/recipe';

/** The kind of meat or fish a dish is made of; null for a dish with none. */
export const mainKindIdOf = (lines: readonly DishLine[]): string | null =>
  lines.find(line => !line.isOptional && line.item?.isMeatOrFish)?.item
    ?.kindId ?? null;
