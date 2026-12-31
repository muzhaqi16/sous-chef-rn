import type { MembershipRole } from '#entities/home/domain/home';

interface HomeWithPantries {
  id: string;
  name: string;
  myMembership: { role: MembershipRole; canAddItems: boolean } | null;
  pantries: readonly MoveTarget[];
  pantriesComplete: boolean;
}

export interface MoveTarget {
  id: string;
  name: string;
  isDefault: boolean;
}

export type MoveTargets =
  | { status: 'ready'; pantries: readonly MoveTarget[] }
  | { status: 'noPantry' }
  /** The home's pantries are not held yet, which is not having none. */
  | { status: 'unheld' }
  | { status: 'notAllowed'; homeName: string };

// Mirrors the API's ADD_ITEMS capability: an owner or admin always has it,
// anyone else through the membership's `canAddItems` flag.
function canAddTo(home: HomeWithPantries): boolean {
  const membership = home.myMembership;
  if (!membership) return false;
  return (
    membership.role === 'OWNER' ||
    membership.role === 'ADMIN' ||
    membership.canAddItems
  );
}

/**
 * The pantries a single move offers: the selected home's only. The API takes
 * any home the caller can add to, but listing every home's pantries makes a
 * long picker for a choice that is almost always the current home.
 */
export function moveTargets(
  homes: readonly HomeWithPantries[],
  selectedHomeId: string | null,
): MoveTargets {
  const home = homes.find(candidate => candidate.id === selectedHomeId);
  const pantries = home?.pantries ?? [];
  if (home && pantries.length === 0 && !home.pantriesComplete) {
    return { status: 'unheld' };
  }
  if (!home || pantries.length === 0) return { status: 'noPantry' };
  if (!canAddTo(home)) return { status: 'notAllowed', homeName: home.name };
  return { status: 'ready', pantries };
}

/** The pantry the app is on, else the home's default, else the first. */
export function initialMoveTarget(
  pantries: readonly MoveTarget[],
  preferredPantryId: string | null,
): string | null {
  const preferred =
    pantries.find(pantry => pantry.id === preferredPantryId) ??
    pantries.find(pantry => pantry.isDefault) ??
    pantries[0];
  return preferred?.id ?? null;
}
