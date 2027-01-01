import type { LocalInputs } from '#replica/pendingWrite';
import { generateId } from '#utils/generateId';
import { isRecord } from '#utils/isRecord';
import type { BatchNarrower } from './types';

/** What a narrowed batch keeps: its elements, and their places in the first. */
export interface KeptElements {
  kept: readonly unknown[];
  places: ReadonlySet<number>;
}

/** The string `field` of each kept element. */
export const keptIds = (kept: readonly unknown[], field: string): Set<string> =>
  new Set(
    kept.flatMap(element => {
      const value = isRecord(element) ? element[field] : undefined;
      return typeof value === 'string' ? [value] : [];
    }),
  );

/** The rows of `rows` whose `field` is in `ids`; anything else as it was. */
export const rowsAmong = (
  rows: unknown,
  ids: ReadonlySet<string>,
  field = 'id',
): unknown =>
  Array.isArray(rows)
    ? rows.filter((row: unknown) => {
        const id = isRecord(row) ? row[field] : undefined;
        return typeof id === 'string' && ids.has(id);
      })
    : rows;

/**
 * A batch narrowed to the elements under `key` at the places given, as a write
 * with an id of its own, which is its key: a resend under the first key answers
 * what that send did. `inputsOf` keeps what the local rows need of them, and
 * `versions` names the list stating the versions of a list of ids.
 */
export const keepElements =
  (
    key: string,
    inputsOf: (inputs: LocalInputs, elements: KeptElements) => LocalInputs,
    versions?: string,
  ): BatchNarrower =>
  ({ variables, pendingWrite }, places) => {
    const input: unknown = variables.input;
    const elements: unknown = isRecord(input) ? input[key] : undefined;
    if (places.size === 0 || !isRecord(input) || !Array.isArray(elements)) {
      return null;
    }
    const kept = elements.filter((_element: unknown, at: number) =>
      places.has(at),
    );
    const narrowed = { ...input, [key]: kept };
    const ids = new Set(kept.filter(id => typeof id === 'string'));
    return {
      variables: {
        ...variables,
        input:
          versions && versions in input
            ? { ...narrowed, [versions]: rowsAmong(input[versions], ids) }
            : narrowed,
      },
      pendingWrite: pendingWrite && {
        id: generateId(),
        inputs: inputsOf(pendingWrite.inputs, { kept, places }),
      },
    };
  };
