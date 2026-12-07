import { heldReplica } from '#replica/heldReplica';
import { useTableRead } from '#replica/useLiveRows';
import { readSaves } from './heldRecipes';
import { SAVED_RECIPE_TABLE } from './savedRecipeRows.generated';

/** The ids of the recipes the person saved. */
export const useSavedRecipeIds = (): ReadonlySet<string> =>
  useTableRead(
    heldReplica(),
    SAVED_RECIPE_TABLE.name,
    'saved-ids',
    open => new Set(readSaves(open).map(save => save.recipeId)),
    new Set<string>(),
  );
