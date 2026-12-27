import {
  withCurrentUnits,
  type ReplayPreparer,
} from '#apollo/offlineQueue/replayPreparation';
import { PANTRY_ITEM_TABLE } from '#entities/pantryItem/pantryRows.generated';
import { heldRow } from '#replica/useRow';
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
