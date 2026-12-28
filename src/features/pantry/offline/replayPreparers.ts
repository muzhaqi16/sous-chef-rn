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

/** A count at the version of its stack the device holds. */
function atHeldVersion(count: unknown, stackId: unknown): unknown {
  const held =
    typeof stackId === 'string' ? heldRow(PANTRY_ITEM_TABLE, stackId) : null;
  return held && isRecord(count) ? { ...count, version: held.version } : count;
}

/**
 * A refused count the person retries, a stock check's or an item's own, applies
 * to each stack as it is now: it names the version the device holds, and keeps
 * what was counted. Replayed on its own, it keeps the version the household saw.
 */
export const retryCountAsItStands: ReplayPreparer = ({
  variables,
  overwrites,
}) => {
  const input: unknown = variables.input;
  if (!overwrites || !isRecord(input)) return Promise.resolve(variables);
  const { entries } = input;
  return Promise.resolve({
    ...variables,
    input: Array.isArray(entries)
      ? {
          ...input,
          entries: entries.map((entry: unknown) =>
            atHeldVersion(entry, isRecord(entry) && entry.pantryItemId),
          ),
        }
      : atHeldVersion(input, input.id),
  });
};
