import { isMilderSeverity } from '#domain/dietary';
import type { RestrictionSeverity } from '#entities/account/domain/dietaryRestriction';
import type { UpdateRestrictionInput } from '#graphql/generated/schemaTypes';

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
