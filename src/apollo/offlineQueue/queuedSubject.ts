import { getOperationAST, type DocumentNode } from 'graphql';
import { inputTypeNameOf } from '#apollo/utils/documentOperation';
import { LOCAL_WRITES } from '#apollo/pendingWrites/localWriteRegistry';
import type {
  RegisteredWrite,
  WriteSubject,
} from '#apollo/pendingWrites/types';
import type { AddRestrictionInput } from '#graphql/generated/schemaTypes';
import type { QueuedMutation, RowAdoption } from './types';
import { isRecord } from '#utils/isRecord';
import { versionOf } from '#apollo/utils/returnedVersion';
import type { PendingWrite } from '#replica/pendingWrite';
import type { Holds } from '#replica/rowTables';

export interface QueuedSubject {
  /** What the write creates or changes: its withdrawal target and pending ids. */
  subjectIds: string[];
  /** What the write is derived from: a dependency, never a target. */
  sourceIds: string[];
  /**
   * What the write creates under ids of the device's, which the server has never
   * seen: subjects of it, and rows only its own inputs name (`LocalWrite.makes`).
   */
  mintedIds: string[];
}

/** The local write a queued document sends, if it is one. */
export const localWriteOf = (
  mutation: DocumentNode,
): RegisteredWrite | undefined => {
  // Never throws, as `operationNameOf` does: an unnamed document has none.
  const name = getOperationAST(mutation)?.name?.value;
  return name === undefined ? undefined : LOCAL_WRITES[name];
};

/** The pending write a queued entry carries, for an operation with one. */
export const pendingWriteOf = ({
  pendingWrite,
  operationName,
  mutation,
  variables,
}: QueuedMutation): PendingWrite[] =>
  pendingWrite
    ? [{ ...pendingWrite, operationName, document: mutation, variables }]
    : [];

/**
 * What a write's descriptor states of its subject. Unstated, the input's name
 * says: its `id`, minted by a `Create*Input`, deleted by a `Delete*Input`.
 */
const subjectOf = (mutation: DocumentNode): WriteSubject =>
  localWriteOf(mutation)?.subject ?? {};

const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

/** A listed entry's own fields: an `@oneOf` holds them under its choice. */
const entryFields = (entry: unknown, { mints }: WriteSubject): unknown =>
  typeof mints === 'string' && isRecord(entry)
    ? Object.values(entry).find(isRecord)
    : entry;

/** A listed entry's row: the entry itself in a list of ids, else its `rowKey`. */
function entryId(entry: unknown, subject: WriteSubject): unknown {
  const fields = entryFields(entry, subject);
  if (isId(fields)) return fields;
  return isRecord(fields) ? fields[subject.rowKey ?? 'id'] : undefined;
}

function isNamedIn(
  ids: ReadonlySet<string>,
  entry: unknown,
  subject: WriteSubject,
): boolean {
  const id = entryId(entry, subject);
  return isId(id) && ids.has(id);
}

/** Whether a queued write deletes the entity its subject names. */
export const deletesItsSubject = ({
  mutation,
}: {
  mutation: DocumentNode;
}): boolean =>
  subjectOf(mutation).deletes !== undefined ||
  (inputTypeNameOf(mutation)?.startsWith('Delete') ?? false);

/** Whether a queued delete goes in place of the unsent writes to its rows. */
export const supersedesChanges = (entry: { mutation: DocumentNode }): boolean =>
  deletesItsSubject(entry) &&
  subjectOf(entry.mutation).deletes !== 'afterChanges';

/** The API's name for a write of one entity: `Create|Update|Delete<Type>Input`. */
const ENTITY_WRITE_INPUT = /^(?:Create|Update|Delete)([A-Z][A-Za-z]*)Input$/;

/**
 * The type of the entity a write's `id` names, read off its input type: what to
 * call the write when the cache does not hold the row. Null for an input whose
 * subject is another field, or whose name states no type.
 */
export function subjectTypeOf({
  mutation,
}: {
  mutation: DocumentNode;
}): string | null {
  const typeName = inputTypeNameOf(mutation);
  if (!typeName || subjectOf(mutation).key !== undefined) return null;
  return ENTITY_WRITE_INPUT.exec(typeName)?.[1] ?? null;
}

/**
 * Reads a queued write's subject: the row its descriptor names, else its
 * `input.id`. `variables` is optional because an entry is read back from
 * persisted JSON.
 */
export function queuedSubject({
  mutation,
  variables,
  pendingWrite,
}: {
  mutation: DocumentNode;
  variables?: QueuedMutation['variables'];
  pendingWrite?: Pick<PendingWrite, 'inputs'>;
}): QueuedSubject {
  const fields: unknown = variables?.input;
  if (!isRecord(fields)) {
    return { subjectIds: [], sourceIds: [], mintedIds: [] };
  }

  const subject = subjectOf(mutation);
  const { key = 'id', mints } = subject;
  const value = fields[key];

  const idsOf = (entries: readonly unknown[]) =>
    entries.map(entry => entryId(entry, subject)).filter(isId);
  const listed: unknown[] = Array.isArray(value) ? value : [value];
  const subjectIds = idsOf(listed);
  const sourceIds = key !== 'id' && isId(fields.id) ? [fields.id] : [];
  const made = pendingWrite
    ? localWriteOf(mutation)?.makes?.(pendingWrite.inputs) ?? []
    : [];
  if (typeof mints === 'string') {
    const minted = listed.filter(entry => isRecord(entry) && !!entry[mints]);
    return { subjectIds, sourceIds, mintedIds: [...idsOf(minted), ...made] };
  }
  const isMinted =
    mints === true ||
    (key === 'id' &&
      (inputTypeNameOf(mutation)?.startsWith('Create') ?? false));

  return {
    subjectIds,
    sourceIds,
    mintedIds: [...(isMinted ? subjectIds : []), ...made],
  };
}

/** A write as its input states versions, and the row it stays in order behind. */
type VersionedWrite = Pick<QueuedMutation, 'mutation' | 'orderedBy'> & {
  variables?: QueuedMutation['variables'];
};

/** Each row a write states a version for, with that version. */
export function statedVersions(write: VersionedWrite): Map<string, number> {
  const stated = new Map<string, number>();
  restatedVersions(write, (rowId, version) => {
    stated.set(rowId, version);
    return version;
  });
  return stated;
}

/**
 * A write's input with each version it states put as `restate` says: the
 * input's own `version` for its one subject, or the row that names
 * (`versionOf`), each listed entry's for a list, or for those listed beside it
 * (`versions`). The same input when none changes; undefined with no input.
 */
export function restatedVersions(
  { mutation, variables, orderedBy }: VersionedWrite,
  restate: (rowId: string, version: number) => number,
): Record<string, unknown> | undefined {
  const fields: unknown = variables?.input;
  if (!isRecord(fields)) return undefined;
  const subject = subjectOf(mutation);
  const key = subject.versions ?? subject.key ?? 'id';
  const value = fields[key];
  if (!Array.isArray(value)) {
    const version = versionOf(fields);
    const locked = subject.versionOf === 'orderedBy' ? orderedBy : value;
    if (!isId(locked) || version === undefined) return fields;
    const next = restate(locked, version);
    return next === version ? fields : { ...fields, version: next };
  }
  const entries = value.map((entry: unknown) => {
    const rowId = entryId(entry, subject);
    const version = versionOf(entry);
    if (!isRecord(entry) || !isId(rowId) || version === undefined) return entry;
    const next = restate(rowId, version);
    return next === version ? entry : { ...entry, version: next };
  });
  return entries.some((entry, at) => entry !== value[at])
    ? { ...fields, [key]: entries }
    : fields;
}

/**
 * A write's variables without the given rows: a list subject keeps its other
 * entries, and `undefined` means none is left, so the write itself goes.
 */
export function withoutSubjects(
  write: { mutation: DocumentNode; variables: QueuedMutation['variables'] },
  drop: ReadonlySet<string>,
): QueuedMutation['variables'] | undefined {
  const fields: unknown = write.variables.input;
  if (!isRecord(fields)) return write.variables;
  const subject = subjectOf(write.mutation);
  const { key = 'id' } = subject;
  const value = fields[key];
  if (!Array.isArray(value)) {
    return isId(value) && drop.has(value) ? undefined : write.variables;
  }
  const isKept = (row: unknown) => !isNamedIn(drop, row, subject);
  const kept = value.filter(isKept);
  if (kept.length === value.length) return write.variables;
  if (kept.length === 0) return undefined;
  const input = { ...fields, [key]: kept };
  const { versions } = subject;
  const stated: unknown = versions ? fields[versions] : undefined;
  return {
    ...write.variables,
    input:
      versions && Array.isArray(stated)
        ? { ...input, [versions]: stated.filter(isKept) }
        : input,
  };
}

/** The row `withoutSubjects` takes out at each place of a write's batch; null where one stays. */
export function rowsDropped(
  write: { mutation: DocumentNode; variables: QueuedMutation['variables'] },
  drop: ReadonlySet<string>,
): (string | null)[] {
  const subject = subjectOf(write.mutation);
  const fields: unknown = write.variables.input;
  const value = isRecord(fields) ? fields[subject.key ?? 'id'] : undefined;
  return Array.isArray(value)
    ? value.map((row: unknown) => {
        const id = entryId(row, subject);
        return isId(id) && drop.has(id) ? id : null;
      })
    : [];
}

/**
 * What a later write waits on while this one is undelivered: the rows it
 * changes or makes, and its order.
 */
export function holdsBack(
  write: Pick<
    QueuedMutation,
    'mutation' | 'variables' | 'orderedBy' | 'pendingWrite'
  >,
): string[] {
  const { subjectIds, mintedIds } = queuedSubject(write);
  return [
    ...new Set([
      ...subjectIds,
      ...mintedIds,
      ...[write.orderedBy].filter(isId),
    ]),
  ];
}

/**
 * Input keys that name the PARENT a queued write attaches to. A deferred
 * parent holds these children back; the keys stay out of a write's
 * `subjectIds`, so a refused child never evicts its parent.
 */
export const PARENT_REFERENCE_KEYS = [
  'homeId',
  'pantryId',
  'shoppingListId',
  // Where a completed list's unbought lines go: a list just made for them.
  'moveUnboughtToShoppingListId',
  'shoppingListItemId',
  'afterItemId',
  'beforeItemId',
  'storageLocationId',
  'parentLocationId',
  'mealPlanId',
  'mealPlanItemId',
  'templateId',
  'recipeIngredientId',
  'cookingLogId',
  'targetBatchId',
  'purchaseId',
  'recipeId',
  // A store a queued createStore may have minted.
  'storeId',
  'targetStoreId',
  'preferredStoreId',
  // A brand list a queued createBrandList may have minted.
  'brandListId',
] satisfies readonly `${string}Id`[];

/** An input key naming a parent the drain waits for. */
export type ParentReferenceKey = (typeof PARENT_REFERENCE_KEYS)[number];

/** Names the write's own row, or the stack a nested entry draws on: a cook's. */
const STACK_KEY = 'pantryItemId' satisfies SubjectIdKey;

/** Names, by its `id`, the row a new one takes the place of. */
const REPLACED_KEY = 'replaces' satisfies keyof AddRestrictionInput;

/** The ids `value` states under `keys`, and those it replaces, at any depth. */
function idsUnder(value: unknown, keys: readonly string[]): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((element: unknown) => idsUnder(element, keys));
  }
  if (!isRecord(value)) return [];
  const replaced = value[REPLACED_KEY];
  return [
    ...keys.map(key => value[key]).filter(isId),
    ...(isRecord(replaced) ? [replaced.id].filter(isId) : []),
    ...Object.values(value).flatMap(field => idsUnder(field, keys)),
  ];
}

/**
 * What a write waits on: the parents it attaches to at any depth (a purchase's
 * `receipt.storeId`), the stacks a cook draws on, the row a new one replaces,
 * and what it is derived from (a fork's source recipe).
 */
export function dependencyIdsOf(write: {
  mutation: DocumentNode;
  variables?: QueuedMutation['variables'];
}): string[] {
  const input: unknown = write.variables?.input;
  const { subjectIds, sourceIds } = queuedSubject(write);
  const drawn = idsUnder(input, [STACK_KEY]).filter(
    id => !subjectIds.includes(id),
  );
  return [
    ...new Set([
      ...sourceIds,
      ...idsUnder(input, PARENT_REFERENCE_KEYS),
      ...drawn,
    ]),
  ];
}

/**
 * What a batch names, told apart: what the whole write needs, and what each
 * listed entry does, its own row first. Null for a write of one row.
 */
export function batchNamesOf({
  mutation,
  variables,
  orderedBy,
}: Pick<QueuedMutation, 'mutation' | 'variables' | 'orderedBy'>): {
  shared: string[];
  entries: string[][];
} | null {
  const fields: unknown = variables.input;
  if (!isRecord(fields)) return null;
  const subject = subjectOf(mutation);
  const { key = 'id' } = subject;
  const listed = fields[key];
  if (!Array.isArray(listed)) return null;
  const withoutEntries = { input: { ...fields, [key]: [] } };
  return {
    shared: [
      ...dependencyIdsOf({ mutation, variables: withoutEntries }),
      ...[orderedBy].filter(isId),
    ],
    entries: listed.map((entry: unknown) => [
      ...[entryId(entry, subject)].filter(isId),
      ...idsUnder(entry, [...PARENT_REFERENCE_KEYS, STACK_KEY]),
    ]),
  };
}

function replaceId(value: unknown, from: string, to: string): unknown {
  if (value === from) return to;
  if (Array.isArray(value)) {
    return value.map((element: unknown) => replaceId(element, from, to));
  }
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      replaceId(field, from, to),
    ]),
  );
}

/** Whether `value` names the id anywhere. */
export const mentionsId = (value: unknown, id: string): boolean =>
  value === id ||
  (Array.isArray(value)
    ? value.some((element: unknown) => mentionsId(element, id))
    : isRecord(value) &&
      Object.values(value).some(field => mentionsId(field, id)));

/** An input moved off a minted row, at the version the surviving row is at. */
export function inputOnSurvivingRow(
  input: Record<string, unknown>,
  { mintedId, survivingId, version, restate }: RowAdoption,
): Record<string, unknown> {
  if (restate) return restate(input);
  const moved = replaceId(input, mintedId, survivingId);
  if (!isRecord(moved)) return input;
  return version !== undefined && typeof moved.version === 'number'
    ? { ...moved, version }
    : moved;
}

/** `*Id` inputs that name the write's own row. */
export type SubjectIdKey =
  | 'itemId'
  | 'pantryItemId'
  | 'recipeId'
  | 'mealPlanId'
  | 'batchId'
  | 'reviewId'
  | 'clientId'
  | 'newRecipeId';

/**
 * `*Id` inputs that name a second row the write makes: the batch an opening
 * sets apart. A write naming it later is held behind this one by their stack.
 */
export type SetApartIdKey = 'sealedBatchId';

/** `*Id` inputs naming rows no queued write creates, so nothing waits on them. */
export type NeverQueuedReference =
  // Catalog rows are created online only.
  | 'brandId'
  | 'variationId'
  // Store chains are server-owned reference data.
  | 'chainId'
  // One per user, minted by the server at sign-up.
  | 'dietaryProfileId'
  // A receipt parse is created online only, never queued.
  | 'receiptParseId'
  // Curated substitutes are admin reference data.
  | 'substituteId';

/** Compiles only while no key the drain waits on is also listed as never queued. */
export type NeverQueuedIsNeverWaitedOn = Holds<
  [Extract<NeverQueuedReference, SubjectIdKey | ParentReferenceKey>] extends [
    never,
  ]
    ? true
    : false
>;
