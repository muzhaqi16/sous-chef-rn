import type { MatchUpdate } from '#features/recipes/domain/cookReview';
import { createActionsContext } from '#hooks/utils/createActionsContext';
import { createValueContext } from '#hooks/utils/createValueContext';
import type { ReadingSystem } from '#domain/measure';

const readingSystemContext = createValueContext<ReadingSystem>(
  'MatchReadingSystemProvider',
);

/** The one read of the unit system, for the rows below. */
export const MatchReadingSystemProvider = readingSystemContext.Provider;
export const useMatchReadingSystem = readingSystemContext.useValue;

interface IngredientMatchingActions {
  onUpdate: (index: number, updates: MatchUpdate) => void;
}

const ingredientMatchingContext =
  createActionsContext<IngredientMatchingActions>('IngredientMatchingProvider');

export const IngredientMatchingProvider = ingredientMatchingContext.Provider;
export const useIngredientMatchingActions =
  ingredientMatchingContext.useActions;
