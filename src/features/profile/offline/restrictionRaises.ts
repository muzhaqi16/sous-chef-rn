import type { UnfollowedChange } from '#apollo/offlineQueue/types';
import { extractMutationPayload } from '#apollo/utils/mutationPayload';
import { isMilderSeverity } from '#domain/dietary';
import {
  RestrictionSeverity,
  type AddRestrictionInput,
  type RemoveRestrictionInput,
  type RestrictionChangeInput,
  type UpdateRestrictionInput,
} from '#graphql/generated/schemaTypes';
import { isRecord } from '#utils/isRecord';

interface AtSeverity {
  readonly id: string;
  readonly severity: RestrictionSeverity;
}

/**
 * A change from the severity the person saw: the server refuses it over one
 * another device made since. An allergy is the strictest, so nothing holds it
 * back.
 */
export const severityChangeInput = (
  { id, severity }: AtSeverity,
  seen: RestrictionSeverity | undefined,
): UpdateRestrictionInput =>
  severity === 'ALLERGY'
    ? { id, severity }
    : { id, severity, expectedSeverity: seen };

/** A change as a batch lists it, under the one choice it states. */
export type ListedChange = {
  readonly [K in keyof RestrictionChangeInput]?: unknown;
};

export const idIn = (fields: unknown): string | undefined =>
  isRecord(fields) && typeof fields.id === 'string' ? fields.id : undefined;

/** What a new restriction takes the place of, as the person saw it. */
export const replacesIn = (restriction: unknown): unknown => {
  if (!isRecord(restriction)) return undefined;
  const { replaces }: { readonly [K in keyof AddRestrictionInput]?: unknown } =
    restriction;
  return replaces;
};

/** The row a new restriction takes the place of, by its id. */
export const replacedBy = (restriction: unknown): string | undefined =>
  idIn(replacesIn(restriction));

/** A new restriction, and the one that stands for it by the server's answer. */
export interface AnsweredAdd {
  readonly asked: AtSeverity;
  readonly stands: AtSeverity;
}

const SEVERITIES = new Set<string>(Object.values(RestrictionSeverity));
const isSeverity = (value: unknown): value is RestrictionSeverity =>
  typeof value === 'string' && SEVERITIES.has(value);

/** The severity a change was made from, when it is held to one. */
export const severitySeen = (change: unknown): RestrictionSeverity | null => {
  if (!isRecord(change)) return null;
  const {
    expectedSeverity,
  }: { readonly [K in keyof RemoveRestrictionInput]?: unknown } = change;
  return isSeverity(expectedSeverity) ? expectedSeverity : null;
};

/** What a restriction, or a change of one, names and holds it at. */
export const atSeverity = (value: unknown): AtSeverity | null =>
  isRecord(value) && typeof value.id === 'string' && isSeverity(value.severity)
    ? { id: value.id, severity: value.severity }
    : null;

/** A new restriction as asked, with the one its answer says stands for it. */
export function answeredAdd(
  newRestriction: unknown,
  restriction: unknown,
): AnsweredAdd[] {
  const asked = atSeverity(newRestriction);
  const stands = atSeverity(restriction);
  return asked && stands ? [{ asked, stands }] : [];
}

/** The same of one sent as its own write, by what that answered. */
export function addAnswered(input: unknown, data: unknown): AnsweredAdd[] {
  const payload: unknown = extractMutationPayload(data);
  return isRecord(payload)
    ? answeredAdd(input, payload.dietaryRestriction)
    : [];
}

/** What the person made of a new restriction before its answer came. */
interface MadeSince {
  /** The add as they ask for it by now; none once the one that stands is stricter. */
  readonly wanted?: AnsweredAdd;
  /** What they did that the one that stands does not follow. */
  readonly unfollowed?: UnfollowedChange;
}

/**
 * The one that stands was never on their screen, so it is raised to what they
 * ask for and never lowered or taken off for it. Read off the writes still to
 * land, as the row they made may be unreadable: after an update, say.
 */
export function madeSince(
  { asked, stands }: AnsweredAdd,
  changes: readonly ListedChange[],
): MadeSince {
  let { severity } = asked;
  let unfollowed: UnfollowedChange | undefined;
  for (const { newRestriction, severityChange, removal } of changes) {
    if (replacedBy(newRestriction) === asked.id) return {};
    if (idIn(removal) === asked.id) return { unfollowed: 'removal' };
    const made = atSeverity(severityChange);
    if (made?.id === asked.id) {
      severity = made.severity;
      unfollowed = 'change';
    }
  }
  return isMilderSeverity(severity, stands.severity)
    ? { unfollowed }
    : { wanted: { asked: { ...asked, severity }, stands } };
}

/** A change an answer leaves to send, and the new restriction it is for. */
interface Raise {
  readonly input: UpdateRestrictionInput;
  readonly asked: AtSeverity;
}

/**
 * What is restricted already, as by a product's food, stands as it was held:
 * asked for more strictly, it is still to change. One change for each that
 * stands, to the strictest asked.
 */
export function raisesLeft(answered: readonly AnsweredAdd[]): Raise[] {
  const strictest = new Map<string, AnsweredAdd>();
  for (const add of answered) {
    const { asked, stands } = add;
    if (asked.id === stands.id) continue;
    const least = strictest.get(stands.id)?.asked ?? stands;
    if (isMilderSeverity(least.severity, asked.severity)) {
      strictest.set(stands.id, add);
    }
  }
  return [...strictest].map(([id, { asked, stands }]) => ({
    input: severityChangeInput(
      { id, severity: asked.severity },
      stands.severity,
    ),
    asked,
  }));
}
