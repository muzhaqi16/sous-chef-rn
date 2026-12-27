import type { Amount } from '#domain/measure';
import { addedUp, type MeasuringUnits } from '#entities/unit/domain/conversion';
import { heldOf, roughly, type HeldFood, type StackForNeed } from './heldFood';
import { isGoodOn, type ServingStack } from './pantryCover';

/**
 * Why a food the pantry holds some of is on a made list all the same. The last
 * two only a check of the food finds: there is enough, but somebody asked for
 * more of it, and there is none.
 */
export type WhyListed =
  | {
      readonly why:
        | 'uncompared'
        | 'enoughIfThere'
        | 'pastDate'
        | 'pastDateByThen'
        | 'usedElsewhere'
        | 'enough';
      readonly held: HeldFood;
    }
  | {
      readonly why: 'tooLittle' | 'tooLittleEvenIfThere';
      readonly held: HeldFood;
      readonly needed: readonly Amount[];
    }
  | { readonly why: 'noneLeft' };

/** What a need took of a stack, as a share of the stack and in the unit needed. */
export interface Draw {
  readonly stack: ServingStack;
  readonly share: number;
  readonly taken: Amount;
}

/** One meal's need of a food, and what the pantry did for it. */
export interface ServedNeed {
  /** Null when the recipe states no amount. */
  readonly needed: Amount | null;
  readonly isCovered: boolean;
  /** Its doubted stacks hold what is left to buy, if they are still there. */
  readonly isCoveredIfThere: boolean;
  /** The stacks still good on the meal's day. */
  readonly good: readonly ServingStack[];
  /** Those past their date by then, with some no meal has taken. */
  readonly past: readonly ServingStack[];
  readonly draws: readonly Draw[];
}

/** Below this share, what is left is float noise, not food. */
export const COVERED_WITHIN = 1e-6;

/** How well a stack's entry tells what it holds: a need in its unit does best. */
const saysHeld = ({ stack, neededUnitId }: StackForNeed): number =>
  neededUnitId === null ? 0 : stack.available === null ? 1 : 2;

/** Each stack once, beside the need it compares with where one does. */
export const distinct = (
  needs: readonly ServedNeed[],
  stacksOf: (need: ServedNeed) => readonly ServingStack[],
): StackForNeed[] => {
  const byId = new Map<string, StackForNeed>();
  for (const need of needs) {
    for (const stack of stacksOf(need)) {
      const known = byId.get(stack.id);
      const entry = { stack, neededUnitId: need.needed?.unitId ?? null };
      if (known && saysHeld(known) >= saysHeld(entry)) continue;
      byId.set(stack.id, entry);
    }
  }
  return [...byId.values()];
};

/** What the meals need of a food in all, to read beside what is held. */
export const neededInAll = (
  needs: readonly ServedNeed[],
  units: MeasuringUnits,
): readonly Amount[] =>
  addedUp(
    needs.flatMap(({ needed }) => needed ?? []),
    units,
  ).map(amount => roughly(amount, units));

/**
 * What the pantry holds for a food left off the list. One to check counts the
 * stacks in doubt too: they are what there is to check.
 */
export const heldFor = (
  needs: readonly ServedNeed[],
  units: MeasuringUnits,
  { isToCheck }: { isToCheck: boolean },
): HeldFood =>
  heldOf(
    distinct(needs, ({ good }) =>
      isToCheck ? good : good.filter(({ isInDoubt }) => !isInDoubt),
    ),
    neededInAll(needs, units),
    units,
    { statesNeed: true },
  );

/** The share of each stack the needs took. */
export const sharesTaken = (
  needs: readonly ServedNeed[],
): ReadonlyMap<string, number> => {
  const shares = new Map<string, number>();
  for (const { stack, share } of needs.flatMap(({ draws }) => draws)) {
    shares.set(stack.id, (shares.get(stack.id) ?? 0) + share);
  }
  return shares;
};

/**
 * What the meals took: the stacks whole where they took all of each, else the
 * amount alone, as the rest is another food's or past its date by then.
 */
function takenFor(
  needs: readonly ServedNeed[],
  needed: readonly Amount[],
  units: MeasuringUnits,
): HeldFood {
  const shares = sharesTaken(needs);
  const uncompared = distinct(needs, ({ good, isCovered }) =>
    isCovered ? [] : good.filter(({ available }) => available === null),
  );
  if ([...shares.values()].every(share => share > 1 - COVERED_WITHIN)) {
    const drawn = distinct(needs, ({ draws }) =>
      draws.map(({ stack }) => stack),
    );
    return heldOf([...drawn, ...uncompared], needed, units, {
      statesNeed: true,
    });
  }
  const taken = needs.flatMap(({ draws }) => draws.map(draw => draw.taken));
  return {
    ...heldOf(uncompared, needed, units, { statesNeed: true }),
    counted: addedUp(taken, units).map(amount => roughly(amount, units)),
  };
}

/**
 * Why the pantry does not cover these needs of one food: the first that
 * applies of an amount that does not compare, stock in doubt, too little of
 * it, and stock past its date. Null when it holds none.
 */
export function whyListed(
  needs: readonly ServedNeed[],
  units: MeasuringUnits,
  today: string,
): WhyListed | null {
  const short = needs.filter(({ isCovered }) => !isCovered);
  const good = distinct(short, need => need.good);
  const needed = neededInAll(needs, units);
  const whole = (stacks: readonly StackForNeed[]) =>
    heldOf(stacks, needed, units, { statesNeed: false });

  const sure = good.filter(({ stack }) => !stack.isInDoubt);
  if (sure.some(({ stack }) => stack.available === null)) {
    return { why: 'uncompared', held: whole(sure) };
  }
  const doubted = good.filter(({ stack }) => stack.isInDoubt);
  if (doubted.length > 0 && short.every(need => need.isCoveredIfThere)) {
    return { why: 'enoughIfThere', held: whole(doubted) };
  }
  const past = distinct(short, need => need.past);
  if (good.length === 0 && past.length > 0) {
    const isPastNow = past.every(({ stack }) => !isGoodOn(stack, today));
    // Past is past: what it would come to explains nothing.
    const held = { ...whole(past), about: null };
    return { why: isPastNow ? 'pastDate' : 'pastDateByThen', held };
  }
  const taken = takenFor(needs, needed, units);
  if (taken.counted.length + taken.uncounted.length > 0) {
    return {
      why: doubted.length > 0 ? 'tooLittleEvenIfThere' : 'tooLittle',
      held: taken,
      needed,
    };
  }
  return good.length > 0 ? { why: 'usedElsewhere', held: whole(good) } : null;
}
