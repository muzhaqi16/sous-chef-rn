import {
  CUISINES,
  type Cuisine,
} from '#entities/recipe/domain/recipeCategories';
import type { TranslationKey } from '#i18n';

export interface PopularCuisine {
  /** i18n key path — resolved by the consumer, which has the hook. */
  labelKey: TranslationKey<'recipes'>;
  value: Cuisine;
}

/** Every cuisine resolves through the same key path, popular or not. */
export const cuisineLabelKey = (value: Cuisine): `cuisines.${Cuisine}` =>
  `cuisines.${value}`;

export const POPULAR_CUISINES: PopularCuisine[] = [
  { labelKey: cuisineLabelKey('ITALIAN'), value: 'ITALIAN' },
  { labelKey: cuisineLabelKey('MEXICAN'), value: 'MEXICAN' },
  { labelKey: cuisineLabelKey('CHINESE'), value: 'CHINESE' },
  { labelKey: cuisineLabelKey('JAPANESE'), value: 'JAPANESE' },
  { labelKey: cuisineLabelKey('INDIAN'), value: 'INDIAN' },
  { labelKey: cuisineLabelKey('THAI'), value: 'THAI' },
  {
    labelKey: cuisineLabelKey('MEDITERRANEAN'),
    value: 'MEDITERRANEAN',
  },
  { labelKey: cuisineLabelKey('AMERICAN'), value: 'AMERICAN' },
];

// Helper function to get all cuisine options (popular + remaining)
export const getAllCuisineOptions = () => {
  const popularValues: Cuisine[] = POPULAR_CUISINES.map(c => c.value);
  const allCuisines = CUISINES;

  const remainingCuisines = allCuisines
    .filter(c => !popularValues.includes(c))
    .map(value => ({
      labelKey: cuisineLabelKey(value),
      value,
    }));

  return [...POPULAR_CUISINES, ...remainingCuisines];
};
