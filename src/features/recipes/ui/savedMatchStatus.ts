import type { SavedVerdict } from '#features/recipes/domain/savedMatch';
import type { Translate } from '#i18n/types';
import { cappedNames } from '#utils/cappedNames';
import type { MatchStatus } from './matchStatus';

const listed = (
  names: readonly string[],
  translate: Translate<'recipes'>,
): string => {
  const { shown, remainder } = cappedNames(names);
  return remainder > 0
    ? translate('dietaryAlerts.andMore', { label: shown, count: remainder })
    : shown;
};

/** Where a saved recipe stands for the pantry it was judged against. */
export function savedMatchStatus(
  match: SavedVerdict,
  translate: Translate<'recipes'>,
): MatchStatus {
  if (match === 'leftOut') {
    return { lines: [translate('recipes.notCheckedYet')], tone: 'neutral' };
  }
  if (!match) {
    return { lines: [translate('recipes.notJudged')], tone: 'neutral' };
  }
  const { toBuy, unsure, pastDate, unrecordedBasics } = match;
  const toCheck = [...unsure, ...unrecordedBasics];
  const isCovered = [toBuy, unsure, pastDate].every(
    names => names.length === 0,
  );
  return {
    lines: [
      ...(match.breaksDiet ? [translate('recipes.breaksDiet')] : []),
      ...(isCovered ? [translate('recipes.enoughInPantry')] : []),
      ...(toBuy.length > 0
        ? [
            `${translate('recipes.moreToBuy', {
              count: toBuy.length,
            })} · ${listed(toBuy, translate)}`,
          ]
        : []),
      ...(pastDate.length > 0
        ? [
            translate('recipes.pastItsDate', {
              names: listed(pastDate, translate),
            }),
          ]
        : []),
      ...(toCheck.length > 0
        ? [
            translate('recipes.checkYouHave', {
              names: listed(toCheck, translate),
            }),
          ]
        : []),
    ],
    tone: match.breaksDiet ? 'warning' : isCovered ? 'info' : 'neutral',
  };
}
