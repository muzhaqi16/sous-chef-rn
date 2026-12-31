import { firstNonBlank } from '#domain/firstNonBlank';
import { isRecord } from '#utils/isRecord';
import { ELEMENT_RESULT_FIELDS } from '#graphql/generated/mutationDocuments.generated';
import {
  TopLevelErrorCode,
  type BatchElementOutcome,
  type Mutation,
} from '#graphql/generated/schemaTypes';

/**
 * The two structural rules every errors-as-data reader depends on: which field
 * holds the payload, and whether it is the success member. Answered ONCE — a
 * classifier that diverges from the replay one dequeues a queued write as
 * success while its cache entry stays reverted. `OnePayloadEach` in the generated
 * `mutationDocuments.generated.ts` (the unions) and the `mutationRootFieldCount`
 * lint entry (the operations) guard it.
 */

/** The `__typename` of every member a mutation's result union can resolve as. */
type MutationPayloadTypename = Mutation[Exclude<
  keyof Mutation,
  '__typename'
>]['__typename'];

export type MutationErrorTypename = Extract<
  MutationPayloadTypename,
  `${string}Error`
>;

/**
 * Every member of a mutation result union that is not an `Error` is a success:
 * the payload, or `AlreadyApplied`. The `Error` interface passes too, which is
 * what makes a bare `... on Error` arm classify correctly.
 */
export const isErrorTypename = (
  typename: string,
): typename is MutationErrorTypename => typename.endsWith('Error');

/**
 * Every mutation selects exactly one top-level field, so the payload is the only
 * entry. `null` means present but empty — how the offline queue reports a queued
 * write, so it must reach the caller and not be folded into "missing".
 * `undefined` means `data` was absent, had a field count other than one, or held
 * a non-object — every `Mutation` field returns a `*Result` union.
 */
export function extractMutationPayload(
  data: unknown,
): { __typename?: MutationPayloadTypename; code?: string } | null | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const fields = Object.entries(data).filter(([key]) => key !== '__typename');
  if (fields.length !== 1) return undefined;
  const value: unknown = fields[0]?.[1];
  if (value === null) return null;
  return typeof value === 'object' ? value : undefined;
}

type PayloadOf<TData> = TData extends object
  ? NonNullable<TData[Exclude<keyof TData, '__typename'>]>
  : never;

/**
 * A mutation's payload: its result union minus every `…Error` member and
 * `AlreadyApplied`, a success that answers no payload.
 */
export type AppliedPayload<TData> = Exclude<
  PayloadOf<TData>,
  { __typename: `${string}Error` | 'AlreadyApplied' }
>;

/**
 * The row the write names is already gone. A removal settled with
 * `removal: true` reports that as applied, so its cache update must converge on
 * it too — otherwise the row stays on screen under a silent success.
 */
export function isAlreadyGone(data: unknown): boolean {
  const payload = extractMutationPayload(data);
  return (
    payload?.__typename === 'NotFoundError' ||
    payload?.code === TopLevelErrorCode.NotFound
  );
}

/** A resend of a write that applied, whose rows are gone or whose answer was a secret. */
export const ALREADY_APPLIED = 'AlreadyApplied';

/**
 * The payload of a mutation's result, or null for a refusal, a queued write,
 * or `AlreadyApplied`: applied, with nothing to answer.
 */
export function appliedPayload<TData>(
  data: TData | null | undefined,
): AppliedPayload<TData> | null {
  const payload = extractMutationPayload(data);
  if (
    !payload?.__typename ||
    payload.__typename === ALREADY_APPLIED ||
    isErrorTypename(payload.__typename)
  ) {
    return null;
  }
  return payload as AppliedPayload<TData>;
}

/** A batch answer's per-element results, in request order; none for any other answer. */
function elementResultsOf(payload: unknown): readonly unknown[] {
  if (!isRecord(payload)) return [];
  for (const field of ELEMENT_RESULT_FIELDS) {
    const answered: unknown = payload[field];
    if (Array.isArray(answered)) {
      const results: readonly unknown[] = answered;
      return results;
    }
  }
  return [];
}

const APPLIED: keyof BatchElementOutcome = 'didSucceed';

/** An element of a batch the server refused. */
interface RefusedElement {
  /** Its place in the request. */
  at: number;
  /** Its outcome, which names its row. */
  result: Record<string, unknown>;
  failure: Record<string, unknown>;
}

/**
 * The elements a batch answer refused. A removal's element "not found" is gone
 * already, as a removal of one row reads it, so it is not among them.
 */
export const refusedElementsOf = (
  payload: unknown,
  { removal = false }: { removal?: boolean } = {},
): RefusedElement[] =>
  elementResultsOf(payload).flatMap((result, position) => {
    if (!isRecord(result) || result[APPLIED] !== false) return [];
    const failure = isRecord(result.failure) ? result.failure : {};
    if (removal && failure.code === TopLevelErrorCode.NotFound) return [];
    const at = typeof result.index === 'number' ? result.index : position;
    return [{ at, result, failure }];
  });

/**
 * The path of the first field a `ValidationError` or batch failure names, from
 * its `issues` in the order the server checked them; null for a whole-input rule.
 */
export function firstIssuePath(issues: unknown): string | null {
  if (!Array.isArray(issues)) return null;
  const first: unknown = issues[0];
  return isRecord(first) && typeof first.path === 'string'
    ? firstNonBlank(first.path) ?? null
    : null;
}

/** A refused path's names, a list index being none: `lines[1].size` is `lines`, `size`. */
export const namedSegments = (path: string | null | undefined): string[] =>
  path?.split(/[.[\]]+/).filter(segment => /\D/.test(segment)) ?? [];

/** The input a refused path names: `input.media.imageUrl` is `imageUrl`. */
export const lastNamedSegment = (
  path: string | null | undefined,
): string | null => namedSegments(path).pop() ?? null;

/**
 * Which input a refusal was about, as a BARE field name (an issue's path can be
 * dotted). `message` is deliberately NOT returned — it is server-authored English
 * — so the field routes to localized copy. The cost: one field can carry several
 * rules, and one string has to cover them all.
 */
export function validationFieldName(data: unknown): string | null {
  const payload = extractMutationPayload(data);
  if (!payload || payload.__typename !== 'ValidationError') return null;
  return lastNamedSegment(
    firstIssuePath('issues' in payload ? payload.issues : null),
  );
}
