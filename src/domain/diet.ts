/** A diet a person follows or a recipe keeps, by the API's names for them. */
export type Diet =
  | 'GLUTEN_FREE'
  | 'KETO'
  | 'LACTO_VEGETARIAN'
  | 'LOW_FODMAP'
  | 'OVO_VEGETARIAN'
  | 'PALEO'
  | 'PESCETARIAN'
  | 'PRIMAL'
  | 'VEGAN'
  | 'VEGETARIAN'
  | 'WHOLE30';

/** A food a person cannot eat, or a recipe leaves out, by the API's names. */
export type Intolerance =
  | 'DAIRY'
  | 'EGG'
  | 'FISH'
  | 'GLUTEN'
  | 'GRAIN'
  | 'PEANUT'
  | 'SEAFOOD'
  | 'SESAME'
  | 'SHELLFISH'
  | 'SOY'
  | 'SULFITE'
  | 'TREE_NUT'
  | 'WHEAT';
