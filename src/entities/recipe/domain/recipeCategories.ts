/** A cuisine a recipe belongs to, by the API's names. */
export type Cuisine =
  | 'AFRICAN'
  | 'ALBANIAN'
  | 'AMERICAN'
  | 'ASIAN'
  | 'BRITISH'
  | 'CAJUN'
  | 'CARIBBEAN'
  | 'CHINESE'
  | 'EASTERN_EUROPEAN'
  | 'EUROPEAN'
  | 'FRENCH'
  | 'GERMAN'
  | 'GREEK'
  | 'INDIAN'
  | 'IRISH'
  | 'ITALIAN'
  | 'JAPANESE'
  | 'JEWISH'
  | 'KOREAN'
  | 'LATIN_AMERICAN'
  | 'MEDITERRANEAN'
  | 'MEXICAN'
  | 'MIDDLE_EASTERN'
  | 'NORDIC'
  | 'SOUTHERN'
  | 'SPANISH'
  | 'THAI'
  | 'VIETNAMESE';

/** Every cuisine, in the API's order. */
export const CUISINES: readonly Cuisine[] = [
  'AFRICAN',
  'ALBANIAN',
  'AMERICAN',
  'ASIAN',
  'BRITISH',
  'CAJUN',
  'CARIBBEAN',
  'CHINESE',
  'EASTERN_EUROPEAN',
  'EUROPEAN',
  'FRENCH',
  'GERMAN',
  'GREEK',
  'INDIAN',
  'IRISH',
  'ITALIAN',
  'JAPANESE',
  'JEWISH',
  'KOREAN',
  'LATIN_AMERICAN',
  'MEDITERRANEAN',
  'MEXICAN',
  'MIDDLE_EASTERN',
  'NORDIC',
  'SOUTHERN',
  'SPANISH',
  'THAI',
  'VIETNAMESE',
];

/** How hard a recipe is to make, by the API's names. */
export type Difficulty = 'VERY_EASY' | 'EASY' | 'MEDIUM' | 'HARD' | 'EXPERT';

/** What kind of dish a recipe makes, by the API's names. */
export type RecipeCategory =
  | 'APPETIZER'
  | 'BAKING'
  | 'BEVERAGE'
  | 'BREAKFAST'
  | 'CONDIMENT'
  | 'DESSERT'
  | 'DINNER'
  | 'LUNCH'
  | 'MAIN_COURSE'
  | 'SAUCE'
  | 'SIDE_DISH'
  | 'SNACK';
