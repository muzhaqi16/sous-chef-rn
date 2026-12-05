import {
  withCurrentUnits,
  type ReplayPreparer,
} from '#apollo/offlineQueue/replayPreparation';
import type { RefusedRowsNarrower } from '#apollo/offlineQueue/types';
import { generateEntityId } from '#utils/generateEntityId';
import { isRecord } from '#utils/isRecord';

/**
 * A queued create replays with `forceAdd`: a stack for the same item and unit
 * that another member added while it sat queued absorbs it under its own id
 * (adopted by its merge reporter) rather than refusing it as a
 * duplicate.
 */
export const preparePantryItemCreate: ReplayPreparer = async (
  mutation,
  context,
) => {
  const variables = await withCurrentUnits(mutation, context);
  const input: unknown = variables.input;
  return isRecord(input)
    ? { ...variables, input: { ...input, forceAdd: true } }
    : variables;
};

/**
 * A refused stock check the person retries applies to each stack as it is now:
 * the API takes an entry with no `expectedVersion` that way. Replayed on its
 * own, it keeps the version the household saw.
 */
export const retryStockCheckAsItStands: ReplayPreparer = ({
  variables,
  overwrites,
}) => {
  const input: unknown = variables.input;
  if (!overwrites || !isRecord(input) || !Array.isArray(input.entries)) {
    return Promise.resolve(variables);
  }
  const entries = input.entries.map((entry: unknown) => {
    if (!isRecord(entry)) return entry;
    const { expectedVersion: _seen, ...asItStands } = entry;
    return asItStands;
  });
  return Promise.resolve({ ...variables, input: { ...input, entries } });
};

/** The stacks whose entries a stock check's answer refused. */
const refusedStacks = (payload: unknown): ReadonlySet<string> =>
  new Set(
    (isRecord(payload) && Array.isArray(payload.results)
      ? payload.results
      : []
    ).flatMap((result: unknown) =>
      isRecord(result) &&
      result.success === false &&
      typeof result.pantryItemId === 'string'
        ? [result.pantryItemId]
        : [],
    ),
  );

const aboutRefused =
  (refused: ReadonlySet<string>) =>
  (row: unknown): boolean =>
    isRecord(row) &&
    typeof row.pantryItemId === 'string' &&
    refused.has(row.pantryItemId);

/**
 * A stock check whose answer refused rows keeps only those, under a key of its
 * own: the API answers a resend of the first key with what that send did, so
 * the refused rows would never apply, and a row that landed is not counted
 * again over what changed since.
 */
export const keepRefusedStockCheckRows: RefusedRowsNarrower = (
  { variables, pendingWrite },
  payload,
) => {
  const refused = refusedStacks(payload);
  const input: unknown = variables.input;
  if (refused.size === 0 || !isRecord(input) || !Array.isArray(input.entries)) {
    return null;
  }
  const rows: unknown = pendingWrite?.inputs.rows;
  return {
    variables: {
      ...variables,
      input: {
        ...input,
        idempotencyKey: generateEntityId(),
        entries: input.entries.filter(aboutRefused(refused)),
      },
    },
    pendingWrite: pendingWrite && {
      ...pendingWrite,
      inputs: {
        ...pendingWrite.inputs,
        rows: Array.isArray(rows) ? rows.filter(aboutRefused(refused)) : rows,
      },
    },
  };
};
