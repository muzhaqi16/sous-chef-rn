import type { LocalInputs } from '#replica/pendingWrite';
import { generateId } from '#utils/generateId';
import { isRecord } from '#utils/isRecord';
import type { RefusedRowsNarrower } from './types';

/** The places in the request of the elements a batch answer failed. */
function failedPlaces(payload: unknown): ReadonlySet<number> {
  const results: unknown = isRecord(payload) ? payload.results : undefined;
  if (!Array.isArray(results)) return new Set();
  return new Set(
    results.flatMap((result: unknown, at: number) =>
      isRecord(result) && result.success === false
        ? [typeof result.index === 'number' ? result.index : at]
        : [],
    ),
  );
}

/** What a narrowed batch keeps: its failed elements, and their places in the first. */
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

/** The rows of `rows` whose `id` is in `ids`; anything else as it was. */
export const rowsAmong = (rows: unknown, ids: ReadonlySet<string>): unknown =>
  Array.isArray(rows)
    ? rows.filter(
        row => isRecord(row) && typeof row.id === 'string' && ids.has(row.id),
      )
    : rows;

/**
 * A batch narrowed to the elements under `key` its answer failed, matched by
 * place, as a write with an id of its own, which is its key: a resend under
 * the first key answers them as they failed. `inputsOf` keeps what the local
 * rows need of them.
 */
export const keepFailedElements =
  (
    key: string,
    inputsOf: (inputs: LocalInputs, elements: KeptElements) => LocalInputs,
  ): RefusedRowsNarrower =>
  ({ variables, pendingWrite }, payload) => {
    const places = failedPlaces(payload);
    const input: unknown = variables.input;
    const elements: unknown = isRecord(input) ? input[key] : undefined;
    if (places.size === 0 || !isRecord(input) || !Array.isArray(elements)) {
      return null;
    }
    const kept = elements.filter((_element: unknown, at: number) =>
      places.has(at),
    );
    return {
      variables: { ...variables, input: { ...input, [key]: kept } },
      pendingWrite: pendingWrite && {
        id: generateId(),
        inputs: inputsOf(pendingWrite.inputs, { kept, places }),
      },
    };
  };
