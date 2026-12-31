import type { Diet } from '#domain/diet';
import { dietGroup, isLifestyleDiet } from '#domain/dietary';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';

/** A restriction the person changes, as they saw it. */
export interface SeenRestriction {
  readonly id: string;
  /** The severity it showed; left out, the one the profile holds now. */
  readonly seen?: RestrictionSeverity;
}

interface NewRestriction {
  readonly type: 'add';
  /** Minted on the device. */
  readonly id: string;
  readonly restriction: RestrictionKind;
  readonly severity: RestrictionSeverity;
  readonly notes?: string;
  /** The restriction that goes once this one stands. */
  readonly replaces?: SeenRestriction;
}

/** One change to what a person restricts. */
export type RestrictionChange =
  | NewRestriction
  | (SeenRestriction & {
      readonly type: 'severity';
      readonly severity: RestrictionSeverity;
    })
  | (SeenRestriction & { readonly type: 'remove' });

/**
 * What became of a change. Its restriction was taken off elsewhere: `gone`; or
 * was changed there: `changed`, the profile showing it as it is.
 */
export type RestrictionOutcome = 'saved' | 'gone' | 'changed' | 'failed';

/**
 * `changes` with each diet dropped for another of its group made one change
 * with it, so a refusal keeps the old one and no group ever holds two.
 */
export function replacingDiets(
  changes: readonly RestrictionChange[],
  held: readonly { readonly id: string; readonly diet?: Diet | null }[],
): RestrictionChange[] {
  const dropped = changes.flatMap(change => {
    const row = held.find(({ id }) => id === change.id);
    return change.type === 'remove' && row
      ? [{ id: row.id, diet: row.diet, seen: change.seen }]
      : [];
  });
  const replaced = new Set<string>();
  const paired = changes.map((change): RestrictionChange => {
    if (change.type !== 'add') return change;
    const { diet } = change.restriction;
    if (!diet || !isLifestyleDiet(diet)) return change;
    const old = dropped.find(
      row =>
        row.diet &&
        dietGroup(row.diet) === dietGroup(diet) &&
        !replaced.has(row.id),
    );
    if (!old) return change;
    replaced.add(old.id);
    return { ...change, replaces: { id: old.id, seen: old.seen } };
  });
  return paired.filter(
    change => change.type !== 'remove' || !replaced.has(change.id),
  );
}
