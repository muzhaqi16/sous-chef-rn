/**
 * A queued write replays as the document it was queued as: the API's canonical
 * mutations are safe to send again. What a replay restates is only what the
 * device knows better by then, such as a unit the vocabulary repair retired.
 * Each feature owns its preparers under its own `offline/`.
 */
import type { OperationVariables } from '@apollo/client';
import type { QueuedMutation, ReplayInputs } from './types';
import { firstNonBlank } from '#domain/firstNonBlank';
import { isRecord } from '#utils/isRecord';
import { unitIndexIn } from '#entities/unit/unitData';
import { heldReplica } from '#replica/heldReplica';

export interface ReplayContext {
  /** Whether this attempt follows a refusal naming a retired unit. */
  unitsRefreshed: boolean;
}

export type ReplayPreparer = (
  mutation: QueuedMutation,
  context: ReplayContext,
) => Promise<OperationVariables>;

type Input = Record<string, unknown>;
export type UnitRef = Record<string, unknown>;

/** Every input field that takes a `UnitRefInput` is `unit` or `…Unit`. */
const takesUnitRef = (field: string) =>
  field === 'unit' || field.endsWith('Unit');

/** The unit references `value` holds, however deep. */
function unitRefsIn(value: unknown): UnitRef[] {
  if (Array.isArray(value)) return value.flatMap(unitRefsIn);
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([field, held]) =>
    takesUnitRef(field) && isRecord(held) ? [held] : unitRefsIn(held),
  );
}

type Restate = (ref: UnitRef) => UnitRef;

/** `record` with each unit reference in it, however deep, put through `restate`. */
const restatingFields = (record: Input, restate: Restate): Input =>
  Object.fromEntries(
    Object.entries(record).map(([field, held]) => [
      field,
      takesUnitRef(field) && isRecord(held)
        ? restate(held)
        : restatingUnits(held, restate),
    ]),
  );

/** `value` with each unit reference in it, however deep, put through `restate`. */
export function restatingUnits(value: unknown, restate: Restate): unknown {
  if (Array.isArray(value)) {
    return value.map((each: unknown) => restatingUnits(each, restate));
  }
  return isRecord(value) ? restatingFields(value, restate) : value;
}

const capturedSymbolKey = (unitId: string) => `unit:${unitId}`;

/** A unit id's symbol, as the reference data holds it. */
const unitSymbolOf = (unitId: string): string | undefined =>
  firstNonBlank(unitIndexIn(heldReplica()).get(unitId)?.symbol);

/**
 * The symbol of every unit the write names, read when it is queued: the
 * vocabulary repair may retire the id before the replay runs.
 */
export function captureUnitSymbols(mutation: QueuedMutation): ReplayInputs {
  const entries = unitRefsIn(mutation.variables.input).flatMap(({ id }) => {
    if (typeof id !== 'string' || id === '') return [];
    const symbol = unitSymbolOf(id);
    return symbol ? [[capturedSymbolKey(id), symbol]] : [];
  });
  return Object.fromEntries(entries) as ReplayInputs;
}

const symbolFor = (
  mutation: QueuedMutation,
  unitId: string,
): string | undefined =>
  mutation.replayInputs?.[capturedSymbolKey(unitId)] ?? unitSymbolOf(unitId);

/**
 * A `UnitRefInput` naming its unit by symbol where one is known: an id the
 * vocabulary repair retired cannot be re-resolved, a symbol can. `@oneOf`, so
 * the symbol replaces the id.
 */
function bySymbol(mutation: QueuedMutation, ref: UnitRef): UnitRef {
  if (typeof ref.id !== 'string') return ref;
  const symbol = symbolFor(mutation, ref.id);
  return symbol ? { symbol } : ref;
}

/**
 * A single row's unit keeps the id it captured a symbol for until a refusal
 * names that id retired: the id names a unit renamed since, where its
 * captured symbol names another unit, or none.
 */
function rowUnitRef(
  mutation: QueuedMutation,
  { unitsRefreshed }: ReplayContext,
  ref: UnitRef,
): UnitRef {
  const holdsId =
    !unitsRefreshed &&
    typeof ref.id === 'string' &&
    mutation.replayInputs?.[capturedSymbolKey(ref.id)] !== undefined;
  return holdsId ? ref : bySymbol(mutation, ref);
}

/**
 * The input with each unit restated for the server as it stands. A batch
 * line's units go by symbol from the first replay: its refusal does not say which
 * reference failed, so waiting for one would lose the line.
 */
export const withCurrentUnits: ReplayPreparer = (mutation, context) => {
  const { variables } = mutation;
  const input: unknown = variables.input;
  if (!isRecord(input)) return Promise.resolve(variables);
  const { items, ...row } = input;
  const restated = restatingFields(row, ref =>
    rowUnitRef(mutation, context, ref),
  );
  return Promise.resolve({
    ...variables,
    input:
      items === undefined
        ? restated
        : {
            ...restated,
            items: restatingUnits(items, ref => bySymbol(mutation, ref)),
          },
  });
};

/** Replays the write exactly as queued. */
export const asQueued: ReplayPreparer = mutation =>
  Promise.resolve(mutation.variables);
