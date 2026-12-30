/** The sheets Dietary Profile opens, one at a time. */
export type DietaryProfileSheet =
  | { type: 'diet' }
  | { type: 'constraint' }
  | { type: 'intolerance' }
  | { type: 'goal' }
  | { type: 'avoid' }
  | { type: 'dislike' }
  | { type: 'cookingPreferences' }
  | { type: 'macroTargets' };
