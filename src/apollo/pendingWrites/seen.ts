import type { OperationVariables } from '@apollo/client';
import type { Seen } from '#domain/seen';
import { isRecord } from '#utils/isRecord';
import type { RowFields } from './conflictRead';

/** What a seen write sends from: the version looked at, and the record as it read then. */
export interface SeenLock {
  readonly version: number;
  readonly baseline: RowFields;
}

/** A token as the data layer holds it: one read of one record. Plain JSON, so a form or a draft can keep it. */
interface SeenRecord extends Seen, SeenLock {
  readonly id: string;
}

const isSeenRecord = (seen: Seen): seen is SeenRecord =>
  'id' in seen &&
  typeof seen.id === 'string' &&
  'version' in seen &&
  typeof seen.version === 'number' &&
  'baseline' in seen &&
  isRecord(seen.baseline);

/**
 * The record as the person looks at it, minted in the mapper that builds the
 * value they see from the same record: its lock and baseline are one read.
 */
export function see(record: {
  readonly id: string;
  readonly version: number;
}): Seen {
  const seen: SeenRecord = {
    kind: 'Seen',
    id: record.id,
    version: record.version,
    baseline: { ...record },
  };
  return seen;
}

/** What the person saw of `id`; null for a token made for another record. */
export function openSeen(seen: Seen, id: string): SeenLock | null {
  return isSeenRecord(seen) && seen.id === id
    ? { version: seen.version, baseline: seen.baseline }
    : null;
}

/** `variables` sent at `version`, wherever its input stated another. */
export function lockedOn<TVariables extends OperationVariables>(
  variables: TVariables,
  version: number,
): TVariables {
  const { input } = variables;
  return isRecord(input)
    ? { ...variables, input: { ...input, version } }
    : variables;
}
