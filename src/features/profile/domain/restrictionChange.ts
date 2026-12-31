import type { Diet } from '#domain/diet';
import { dietGroup, isLifestyleDiet } from '#domain/dietary';
import type {
  RestrictionKind,
  RestrictionSeverity,
} from '#entities/account/domain/dietaryRestriction';

interface NewRestriction {
  readonly type: 'add';
  /** Minted on the device. */
  readonly id: string;
  readonly restriction: RestrictionKind;
  readonly severity: RestrictionSeverity;
  readonly notes?: string;
  /** The restriction that goes once this one stands, by its id. */
  readonly replaces?: string;
}

/** One change to what a person restricts. */
export type RestrictionChange =
  | NewRestriction
  | {
      readonly type: 'severity';
      readonly id: string;
      readonly severity: RestrictionSeverity;
    }
  | { readonly type: 'remove'; readonly id: string };

/** What became of a change: `gone` when its restriction was taken off elsewhere. */
export type RestrictionOutcome = 'saved' | 'gone' | 'failed';

/**
 * `changes` with each diet dropped for another of its group made one change
 * with it, so a refusal keeps the old one and no group ever holds two.
 */
export function replacingDiets(
  changes: readonly RestrictionChange[],
  held: readonly { readonly id: string; readonly diet?: Diet | null }[],
): RestrictionChange[] {
  const dropped = held.filter(({ id }) =>
    changes.some(change => change.type === 'remove' && change.id === id),
  );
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
    return { ...change, replaces: old.id };
  });
  return paired.filter(
    change => change.type !== 'remove' || !replaced.has(change.id),
  );
}
