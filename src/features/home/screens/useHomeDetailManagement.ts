import { useUpdateHomeFields } from '#features/home/hooks/useUpdateHomeFields';
import { useHomeMembership } from '#features/home/hooks/useHomeMembership';
import type { MembershipPermissionKey } from '#features/home/types';
import type { MembershipRole } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { useVerifiedEmailGate } from '#hooks/auth/useEmailVerification';
import { cleanName } from '#utils/validation/common';
import { useHomeDetailRead } from './useHomeDetailRead';

/**
 * Custom hook for HomeDetailScreen business logic
 * Manages home details, members, and invites
 */
export function useHomeDetailManagement(homeId: string) {
  const { home, homeState, inviteSurfaceHeld, refetch } =
    useHomeDetailRead(homeId);

  const { updateHomeFields } = useUpdateHomeFields(homeId);
  const { requireVerifiedEmail } = useVerifiedEmailGate();
  const {
    updateMembership,
    removeMember,
    revokeInvite,
    leaveHome,
    leaving,
    deleteHome,
    deleting,
    enableJoinLink,
    rotateJoinCode,
    rotatingJoinCode,
    transferOwnership,
    transferringOwnership,
  } = useHomeMembership(homeId, {
    onConflictRefresh: () => {
      void refetch();
    },
  });

  /**
   * Local-first: an absolute field set keyed by the home id, written to the
   * cache before firing and idempotent on a queued replay. The server requires
   * the version for its optimistic-concurrency check.
   */
  /** The reason a rename was refused, for its field; null once it is taken. */
  const saveName = async (typed: string): Promise<string | null> => {
    const name = cleanName(typed);
    if (!home || !name) return null;
    const failure = await updateHomeFields(
      { name },
      home,
      t('errors.updateHomeNameFailed'),
      { onField: true },
    );
    return failure?.body ?? null;
  };

  const changeRole = (membershipId: string, role: MembershipRole) =>
    updateMembership(membershipId, { role });

  // Toggle a single membership permission override. updateMembership returns the
  // updated member (HomeMemberCard_member), so Apollo normalizes it and the
  // toggle reflects the server state.
  const updateMemberPermission = (
    membershipId: string,
    permission: MembershipPermissionKey,
    value: boolean,
  ) => updateMembership(membershipId, { [permission]: value });

  const toggleJoinCode = async (enabled: boolean) => {
    // Only minting a join link is gated; revoking one stays available so an
    // unverified account can always close off a home it already opened.
    if (enabled && !requireVerifiedEmail()) return;

    if (enabled) {
      await enableJoinLink();
      return;
    }
    // No disableHomeJoinLink mutation — the flag is cleared via updateHome.
    if (!home) return;
    await updateHomeFields(
      { allowJoinCode: false },
      home,
      t('errors.updateHomeFailed'),
    );
  };

  return {
    // Data
    home,
    homeState,
    inviteSurfaceHeld,
    leaving,
    deleting,
    refetch,

    // Actions
    saveName,
    changeRole,
    removeMember,
    revokeInvite,
    leaveHome,
    deleteHome,
    toggleJoinCode,
    rotateJoinCode,
    rotatingJoinCode,
    transferOwnership,
    transferringOwnership,
    updateMemberPermission,
  };
}
