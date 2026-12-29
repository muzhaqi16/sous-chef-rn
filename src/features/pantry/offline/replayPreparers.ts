import {
  withCurrentUnits,
  type ReplayPreparer,
} from '#apollo/offlineQueue/replayPreparation';
import { restatedCount } from '#entities/pantryItem/countInput';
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
 * A refused count the person retries, a stock check's or an item's own, applies
 * to each stack as it is now, keeping what was counted (`restatedCount`).
 * Replayed on its own, it keeps the version the household saw.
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
            isRecord(entry) ? restatedCount(entry, entry.pantryItemId) : entry,
          ),
        }
      : restatedCount(input, input.id),
  });
};
