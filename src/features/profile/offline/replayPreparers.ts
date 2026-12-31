import type { ReplayPreparer } from '#apollo/offlineQueue/replayPreparation';
import { DIETARY_RESTRICTION_TABLE } from '#entities/account/accountRows.generated';
import { heldReplicaWrites } from '#replica/heldReplica';
import { isRecord } from '#utils/isRecord';

/** `value` with each severity a restriction was seen at, however deep, as held now. */
function atHeldSeverity(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(atHeldSeverity);
  if (!isRecord(value)) return value;
  const { id, expectedSeverity } = value;
  if (typeof id === 'string' && expectedSeverity) {
    const held = heldReplicaWrites()?.heldRow(
      id,
      DIETARY_RESTRICTION_TABLE.typename,
    );
    return { ...value, expectedSeverity: held?.severity };
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [key, atHeldSeverity(field)]),
  );
}

/**
 * A refused change the person sends again is made of the restriction as the
 * device holds it by then: as it was first seen, it would be refused again.
 */
export const retryAtHeldSeverity: ReplayPreparer = ({
  variables,
  overwrites,
}) =>
  Promise.resolve(
    overwrites
      ? { ...variables, input: atHeldSeverity(variables.input) }
      : variables,
  );
