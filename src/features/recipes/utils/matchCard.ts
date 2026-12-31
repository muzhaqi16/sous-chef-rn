import {
  FEW_TO_BUY,
  type MatchVerdict,
} from '#features/recipes/domain/pantryMatch';
import type { Translate } from '#i18n/types';
import { cappedNames } from '#utils/cappedNames';
import {
  pantryCardCounts,
  type CardCounts,
  type CardStatus,
} from './recipeCardText';

const listed = (
  names: readonly string[],
  translate: Translate<'recipes'>,
): string => {
  const { shown, remainder } = cappedNames(names);
  return remainder > 0
    ? translate('dietaryAlerts.andMore', { label: shown, count: remainder })
    : shown;
};

/**
 * The one thing that most decides whether it can be cooked: none when covered,
 * and more than a few to buy is said by the count alone.
 */
function statusOf(
  match: MatchVerdict,
  translate: Translate<'recipes'>,
): CardStatus | undefined {
  if (match === 'leftOut') {
    return { text: translate('recipes.notCheckedYet'), tone: 'neutral' };
  }
  if (!match) {
    return { text: translate('recipes.notJudged'), tone: 'neutral' };
  }
  const { toBuy, unsure, pastDate } = match;
  if (match.breaksDiet) {
    return { text: translate('recipes.breaksDiet'), tone: 'warning' };
  }
  if (toBuy.length > FEW_TO_BUY) return undefined;
  if (toBuy.length > 0) {
    const names = toBuy.join(', ');
    return { text: translate('recipes.toBuy', { names }), tone: 'neutral' };
  }
  if (pastDate.length > 0) {
    const names = listed(pastDate, translate);
    return {
      text: translate('recipes.pastItsDate', { names }),
      tone: 'neutral',
    };
  }
  if (unsure.length > 0) {
    const names = listed(unsure, translate);
    return {
      text: translate('recipes.checkYouHave', { names }),
      tone: 'neutral',
    };
  }
  return undefined;
}

/** What a recipe's card says of the pantry it was judged against. */
export function matchCard(
  match: MatchVerdict,
  translate: Translate<'recipes'>,
): { status?: CardStatus; counts?: CardCounts } {
  const status = statusOf(match, translate);
  if (!match || match === 'leftOut' || match.held === null) return { status };
  return {
    status,
    counts: pantryCardCounts(
      { have: match.held, need: match.toBuy.length },
      translate,
    ),
  };
}
