import type { BadgeContent } from '#components/atoms/Badge';
import {
  FEW_TO_BUY,
  type MatchVerdict,
} from '#features/recipes/domain/pantryMatch';
import type { Translate } from '#i18n/types';
import { cappedNames } from '#utils/cappedNames';
import { pantryCountBadge } from './pantryCounts';
import type { RowStatus } from './RecipeRowText';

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
): RowStatus | undefined {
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
): { status?: RowStatus; badge?: BadgeContent } {
  const status = statusOf(match, translate);
  if (!match || match === 'leftOut' || match.held === null) return { status };
  const have = match.held;
  const need = match.toBuy.length;
  return {
    status,
    badge: pantryCountBadge(
      { have, need },
      translate('recipes.pantryCounts', {
        used: have,
        count: have + need,
        missing: need,
      }),
    ),
  };
}
