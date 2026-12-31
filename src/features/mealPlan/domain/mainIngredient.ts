import type { DishLine } from '#entities/recipe/domain/recipe';

/**
 * The kind of meat or fish a dish is made of, chicken for a chicken thigh;
 * null for a dish with none.
 */
export function mainKindIdOf(lines: readonly DishLine[]): string | null {
  const main = lines.find(
    line => !line.isOptional && line.item?.isMeatOrFish,
  )?.item;
  return main ? main.broaderFoodIds.at(-1) ?? main.id : null;
}
