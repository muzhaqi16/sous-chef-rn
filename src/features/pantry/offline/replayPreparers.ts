import {
  withCurrentUnits,
  type ReplayPreparer,
} from '#apollo/offlineQueue/replayPreparation';
import type { RefusedRowsNarrower } from '#apollo/offlineQueue/types';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldRow } from '#replica/useRow';
import { generateId } from '#utils/generateId';
import { isRecord } from '#utils/isRecord';

/**
 * A queued create replays with `shouldForceAdd`: a stack for the same item and unit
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
    ? { ...variables, input: { ...input, shouldForceAdd: true } }
    : variables;
};

/**
 * A refused stock check the person retries applies to each stack as it is now:
 * each entry names the version of the stack the device holds, and keeps what
 * was counted. Replayed on its own, it keeps the version the household saw.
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
    if (!isRecord(entry) || typeof entry.pantryItemId !== 'string') {
      return entry;
    }
    const held = heldRow(PANTRY_ITEM_TABLE, entry.pantryItemId);
    return held ? { ...entry, version: held.version } : entry;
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
      result.didSucceed === false &&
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
 * A stock check whose answer refused rows keeps only those, as a write with an
 * id of its own, which is its key: the API answers a resend of the first key
 * with what that send did, so the refused rows would never apply, and a row
 * that landed is not counted again over what changed since.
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
        entries: input.entries.filter(aboutRefused(refused)),
      },
    },
    pendingWrite: pendingWrite && {
      ...pendingWrite,
      id: generateId(),
      inputs: {
        ...pendingWrite.inputs,
        rows: Array.isArray(rows) ? rows.filter(aboutRefused(refused)) : rows,
      },
    },
  };
};
