import { extractMutationPayload } from '#apollo/utils/mutationPayload';
import { isMilderSeverity } from '#domain/dietary';
import {
  RestrictionSeverity,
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

/** A new restriction, and the one that stands for it by the server's answer. */
export interface AnsweredAdd {
  readonly asked: AtSeverity;
  readonly stands: AtSeverity;
}

const SEVERITIES = new Set<string>(Object.values(RestrictionSeverity));
const isSeverity = (value: unknown): value is RestrictionSeverity =>
  typeof value === 'string' && SEVERITIES.has(value);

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

/** A change an answer leaves to send, and the new restrictions it is for. */
interface Raise<T extends AnsweredAdd> {
  readonly input: UpdateRestrictionInput;
  readonly adds: readonly [T, ...T[]];
}

/**
 * What is restricted already, as by a product's food, stands as it was held:
 * asked for more strictly, it is still to change. One change for each that
 * stands, to the strictest asked.
 */
export function raisesLeft<T extends AnsweredAdd>(
  answered: readonly T[],
): Raise<T>[] {
  const short = new Map<string, readonly [T, ...T[]]>();
  for (const add of answered) {
    const { asked, stands } = add;
    if (asked.id === stands.id) continue;
    if (!isMilderSeverity(stands.severity, asked.severity)) continue;
    const others = short.get(stands.id);
    short.set(stands.id, others ? [...others, add] : [add]);
  }
  return [...short].map(([id, adds]) => {
    const strictest = adds.reduce((one, other) =>
      isMilderSeverity(one.asked.severity, other.asked.severity) ? other : one,
    );
    const { severity } = strictest.asked;
    return {
      input: severityChangeInput({ id, severity }, strictest.stands.severity),
      adds,
    };
  });
}
