import type { OperationVariables } from '@apollo/client';
import type { WriteBody } from '#apollo/pendingWrites/types';
import { isOwnKey } from '#domain/isOwnKey';
import type { TutorialProgressInput } from '#graphql/generated/schemaTypes';
import type { RowMutator } from '#replica/rowWrites';
import { isRecord } from '#utils/isRecord';
import { ACCOUNT_TABLE, type AccountFields } from './accountRows.generated';

/**
 * The writes whose answers land on the account's row reach it in order: an
 * answer states the row whole, and the row has no `version` to keep a late
 * answer from putting an older one back.
 */
export const accountRowOrder = { orderedBy: (): string => 'account' };

/** The parts of the account's row a write edits in place. */
export type AccountPart =
  | 'settings'
  | 'profile'
  | 'notificationPreferences'
  | 'dietaryProfile';

/** A write of some fields of one part of the account. */
export type AccountPartInputs<P extends AccountPart> = {
  /** Absent on a write queued before the device held the account's row. */
  userId?: string;
  fields: Partial<NonNullable<AccountFields[P]>>;
};

function withFields<P extends AccountPart>(
  held: AccountFields,
  part: P,
  fields: Partial<NonNullable<AccountFields[P]>>,
): Partial<AccountFields> | null {
  const current = held[part];
  if (!current) return null;
  const patch: Partial<AccountFields> = {};
  patch[part] = { ...current, ...fields };
  return patch;
}

/**
 * A write of one part of the account's row, which shows its fields at once.
 * Every such answer states the `User` row, so the server's row lands from it.
 */
export function accountPartMutator<P extends AccountPart>(
  part: P,
): RowMutator<AccountPartInputs<P>> {
  return {
    apply: (edit, { inputs: { userId, fields } }) => {
      const held = userId ? edit.read(ACCOUNT_TABLE, userId) : null;
      const patch = held && userId ? withFields(held, part, fields) : null;
      if (userId && patch) edit.patch(ACCOUNT_TABLE, userId, patch);
    },
  };
}

/** A settings write: the fields it sets, and the tutorial keys it changes. */
export type SettingsInputs = AccountPartInputs<'settings'> & {
  keys?: { add: readonly string[]; remove: readonly string[] };
};

/**
 * The account's settings, with the write's fields, and its tutorial keys
 * removed then added over the row's own, as the server applies them: a write
 * replayed over a newer server row keeps what another device added.
 */
export const settingsMutator: RowMutator<SettingsInputs> = {
  apply: (edit, { inputs: { userId, fields, keys } }) => {
    const held = userId ? edit.read(ACCOUNT_TABLE, userId) : null;
    if (!userId || !held?.settings) return;
    const settings = { ...held.settings, ...fields };
    if (keys) {
      const removed = new Set(keys.remove);
      const kept = settings.tutorialProgressKeys.filter(
        key => !removed.has(key),
      );
      settings.tutorialProgressKeys = [
        ...kept,
        ...new Set(keys.add.filter(key => !kept.includes(key))),
      ];
    }
    edit.patch(ACCOUNT_TABLE, userId, { settings });
  },
};

/** The tutorial key lists add and remove keys: no later write replaces them. */
const KEY_CHANGES: ReadonlySet<string> = new Set([
  'addTutorialProgressKeys',
  'removeTutorialProgressKeys',
] satisfies (keyof TutorialProgressInput)[]);

type Settings = Record<string, unknown>;

/** Each group of an `updateSettings` input, with the settings it states. */
const groupsOf = (variables: OperationVariables): [string, Settings][] => {
  const input: unknown = variables.input;
  if (!isRecord(input)) return [];
  return Object.entries(input).flatMap(
    ([group, settings]): [string, Settings][] =>
      isRecord(settings) ? [[group, settings]] : [],
  );
};

/**
 * An earlier unsent settings write, without each setting a later one sets:
 * the server keeps the last write it applies, so only the last value is sent.
 */
export function settingsLeftToSend(
  earlier: WriteBody<SettingsInputs>,
  later: OperationVariables,
): WriteBody<SettingsInputs> | null {
  const replaced = new Set(
    groupsOf(later).flatMap(([, settings]) =>
      Object.keys(settings).filter(
        key => settings[key] !== undefined && !KEY_CHANGES.has(key),
      ),
    ),
  );
  const groups = groupsOf(earlier.variables);
  if (
    !groups.some(([, settings]) =>
      Object.keys(settings).some(key => replaced.has(key)),
    )
  ) {
    return earlier;
  }
  const input: Record<string, Settings> = {};
  for (const [group, settings] of groups) {
    const left = Object.entries(settings).filter(([key]) => !replaced.has(key));
    if (left.length > 0) input[group] = Object.fromEntries(left);
  }
  if (Object.keys(input).length === 0) return null;
  const fields = { ...earlier.inputs.fields };
  for (const key of replaced) if (isOwnKey(fields, key)) delete fields[key];
  return {
    variables: { ...earlier.variables, input },
    inputs: { ...earlier.inputs, fields },
  };
}
