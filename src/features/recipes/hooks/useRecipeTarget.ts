import { useEffect, useRef, useState } from 'react';
import { catalogKey } from '#domain/catalogRecipes';
import { useOpenedRecipeId } from '#features/recipes/store/openedCatalogRecipes';
import type { CatalogRecipeHint } from '#features/recipes/domain/recipeTarget';
import {
  useOpenCatalogRecipe,
  type OpenedCatalogRecipe,
} from './useOpenCatalogRecipe';

const hintKey = (hint: CatalogRecipeHint): string =>
  catalogKey({ provider: hint.provider, providerRecipeId: hint.externalId });

const failureOf = (
  hint: CatalogRecipeHint,
  result: OpenedCatalogRecipe,
): { key: string; failure: string } | null =>
  result.opened ? null : { key: hintKey(hint), failure: result.failure };

/**
 * Opens a catalog hint, once per recipe. An open records the recipe's id in
 * the opened-recipes store, which `useRecipeTarget` reads, so only a failure
 * is kept.
 */
function useCatalogOpen(hint: CatalogRecipeHint | undefined) {
  const { openCatalogRecipe } = useOpenCatalogRecipe();
  const [failed, setFailed] = useState<{ key: string; failure: string } | null>(
    null,
  );

  // Through a ref, so the effect keys on the recipe alone and cannot re-fire
  // the mutation on a render that only rebuilt the function.
  const openRef = useRef(openCatalogRecipe);
  useEffect(() => {
    openRef.current = openCatalogRecipe;
  });

  useEffect(() => {
    if (!hint) return;
    let current = true;
    void openRef.current(hint).then(result => {
      if (current) setFailed(failureOf(hint, result));
    });
    return () => {
      current = false;
    };
  }, [hint]);

  // A pull asks again.
  const reopen = async () => {
    if (!hint) return;
    setFailed(failureOf(hint, await openRef.current(hint)));
  };

  return {
    failure:
      failed && hint && failed.key === hintKey(hint) ? failed.failure : null,
    reopen,
  };
}

/**
 * The recipe a target names: by its id, or a catalog recipe opened first. The
 * id is unknown until that open lands; a pull re-opens through `reopen`.
 */
export function useRecipeTarget(target: {
  recipeId?: string;
  catalog?: CatalogRecipeHint;
}) {
  const catalogHint = target.recipeId ? undefined : target.catalog;
  const { failure, reopen } = useCatalogOpen(catalogHint);
  const openedRecipeId = useOpenedRecipeId(catalogHint);
  return {
    recipeId: target.recipeId ?? openedRecipeId,
    catalogHint,
    failure,
    reopen,
  };
}
