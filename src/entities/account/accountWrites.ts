import type { RowMutator } from '#replica/rowWrites';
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
