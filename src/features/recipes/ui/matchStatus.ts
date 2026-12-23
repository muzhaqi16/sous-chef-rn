import type { StatusTone } from '#components/atoms/StatusLine';
import {
  pantryMatch,
  type MatchEvidence,
} from '#features/recipes/domain/recipeCoverage';
import type { Translate } from '#i18n/types';

/** Where a recipe stands for the pantry, as its card's status lines. */
export interface MatchStatus {
  readonly lines: readonly string[];
  readonly tone: StatusTone;
}

/** The count leads, so a long name cut at the row's end never hides it. */
const countFirst = (count: string, held: string | null): string =>
  held ? `${count} · ${held}` : count;

/** The words for `evidence`; `held` says what of the recipe is held. */
export function matchStatus(
  evidence: MatchEvidence,
  translate: Translate<'recipes'>,
  held: string | null = null,
): MatchStatus {
  const match = pantryMatch(evidence);
  switch (match.kind) {
    case 'idea':
      return {
        lines: [
          match.missing
            ? translate('recipes.recipeIdeaToBuy', { count: match.missing })
            : translate('recipes.recipeIdea'),
        ],
        tone: 'neutral',
      };
    case 'shortfall':
      return {
        lines: [
          countFirst(
            translate('recipes.moreToBuy', { count: match.missing }),
            held,
          ),
        ],
        tone: 'neutral',
      };
    case 'needsOthers':
      return {
        lines: [
          countFirst(
            translate('recipes.needsMoreIngredients', { count: match.others }),
            held,
          ),
        ],
        tone: 'neutral',
      };
    case 'trackedOnHand':
      return {
        lines: [
          translate('recipes.trackedOnHand'),
          translate('recipes.basicsNotCounted'),
        ],
        tone: 'info',
      };
    case 'needsChecking': {
      const check = translate('recipes.checkYourPantry');
      return { lines: held ? [held, check] : [check], tone: 'neutral' };
    }
  }
}
