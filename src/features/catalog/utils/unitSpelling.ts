import type { Unit } from '#domain/reference';
import { unitWords } from '#utils/formatQuantity';

const tidied = (text: string) =>
  text.replace(/\./g, '').replace(/\s+/g, ' ').trim();

/**
 * The API's spelling rule (`normalizeUnitSpelling`): lower case, no periods,
 * one space between words, so "Fl. Oz." names the unit `unitBySymbol` gives it.
 */
export const spellingOf = (text: string) => tidied(text).toLowerCase();

/** How closely a unit's words match what was typed; lower is closer. */
function distanceFrom(typed: string, words: readonly string[]): number {
  if (words.some(word => tidied(word) === tidied(typed))) return 0;
  const text = spellingOf(typed);
  const spellings = words.map(spellingOf);
  if (spellings.includes(text)) return 1;
  const startsAWord = spellings.some(spelling =>
    spelling.split(' ').some(word => word.startsWith(text)),
  );
  return startsAWord ? 2 : 3;
}

/**
 * Units in the order a picker lists them: the one named exactly, in the typed
 * case first ("T" and "t" differ), then a word starting with the text, then
 * the rest. Units matching alike keep the order they came in.
 */
export function rankUnits<T extends Pick<Unit, 'name' | 'symbol'>>(
  units: readonly T[],
  typed: string,
): T[] {
  return units
    .map(unit => ({ unit, distance: distanceFrom(typed, unitWords(unit)) }))
    .sort((a, b) => a.distance - b.distance)
    .map(({ unit }) => unit);
}
