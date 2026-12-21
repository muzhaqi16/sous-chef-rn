import type { ListCollaborator } from '#entities/shoppingList/domain/collaborator';
import type { HomeMember } from '#entities/home/domain/home';

/** A list is worth sharing once this many lines are still to buy. */
export const SHARE_OFFER_MIN_TO_BUY = 5;

interface OfferedList {
  viewerId: string;
  /** Sharing is the owner's. */
  isOwner: boolean;
  collaborators: readonly Pick<ListCollaborator, 'collaboratorId' | 'status'>[];
  /** The members of the list's home; null for a list in no home. */
  homeMembers: readonly Pick<HomeMember, 'userId'>[] | null;
  toBuy: number;
}

/**
 * Whether a list is worth offering to share: its owner's, long enough, and
 * seen by nobody else. An invited collaborator counts as someone else; a home
 * whose members the device does not hold is not known to be the owner's alone.
 */
export function isWorthSharing({
  viewerId,
  isOwner,
  collaborators,
  homeMembers,
  toBuy,
}: OfferedList): boolean {
  const sharedAlready = collaborators.some(
    ({ collaboratorId, status }) =>
      status !== 'REMOVED' && collaboratorId !== viewerId,
  );
  const aloneInHome =
    homeMembers === null ||
    (homeMembers.length > 0 &&
      homeMembers.every(({ userId }) => userId === viewerId));
  return (
    isOwner && toBuy >= SHARE_OFFER_MIN_TO_BUY && !sharedAlready && aloneInHome
  );
}
