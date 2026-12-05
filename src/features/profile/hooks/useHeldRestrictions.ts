import { canAlert } from '#domain/dietary';
import { useAccountHeld } from '#entities/user/accountRow';
import type {
  Diet,
  Intolerance,
  ReligiousDiet,
} from '#graphql/generated/schemaTypes';
import { useHomeDietaryNeedsRead } from '#features/home/hooks/useHomeDietaryNeedsRead';
import { useOwnRestrictions } from '#features/profile/offline/useRowRestrictions';

/**
 * A restriction that screens what is suggested: a diet, a religious diet (the
 * user's own only), an allergen or a food.
 */
export interface HeldRestriction {
  diet: Diet | null;
  religiousDiet: ReligiousDiet | null;
  intolerance: Intolerance | null;
  item: { id: string; name: string } | null;
}

const keyOf = ({
  diet,
  religiousDiet,
  intolerance,
  item,
}: HeldRestriction): string =>
  diet ?? religiousDiet ?? intolerance ?? `item:${item?.id ?? ''}`;

/**
 * The restrictions a household check honors: the user's own and those a member
 * shares with the home, each once. `complete` is false until the account is
 * held and the home's read has answered, so a caller unsure of the answer can
 * treat restrictions as held.
 */
export function useHeldRestrictions(homeId: string | null | undefined): {
  restrictions: HeldRestriction[];
  complete: boolean;
} {
  const own = useOwnRestrictions();
  const ownHeld = useAccountHeld();
  const shared = useHomeDietaryNeedsRead(homeId);
  const all: HeldRestriction[] = [
    ...own,
    ...(shared.needs ?? []).flatMap(member =>
      // A home never lists a member's religious diet.
      member.restrictions.map(restriction => ({
        ...restriction,
        religiousDiet: null,
      })),
    ),
  ]
    .filter(canAlert)
    .map(({ diet, religiousDiet, intolerance, item }) => ({
      diet: diet ?? null,
      religiousDiet: religiousDiet ?? null,
      intolerance: intolerance ?? null,
      item: item ? { id: item.id, name: item.name } : null,
    }));

  const byKey = new Map<string, HeldRestriction>();
  for (const held of all) {
    if (!byKey.has(keyOf(held))) byKey.set(keyOf(held), held);
  }

  return {
    restrictions: [...byKey.values()],
    complete: ownHeld && (!homeId || shared.needs !== undefined),
  };
}
