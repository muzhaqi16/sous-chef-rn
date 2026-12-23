import type {
  MembershipRole,
  MembershipStatus,
} from '#entities/home/domain/home';
import type { Translate } from '#i18n/types';
import { firstNonBlank } from '#domain/firstNonBlank';

/**
 * Loose `Membership` shape: different queries select different subsets, so every
 * field beyond `id`/`role`/`status` is optional and the shapes interchange.
 */
export type Member = {
  id: string;
  role: MembershipRole;
  status?: MembershipStatus;
  homeId?: string;
  userId?: string;
  displayName?: string | null;
  canManageHome?: boolean;
  canViewPantry?: boolean;
  canEditPantry?: boolean;
  canAddItems?: boolean;
  canRemoveItems?: boolean;
  canInviteOthers?: boolean;
  user?: {
    id: string;
    email?: string | null;
    /** Readable by anyone sharing a home or list, whatever the profile says. */
    displayName?: string | null;
    profile?: {
      displayName?: string | null;
    } | null;
  } | null;
};

/** Resolves to "You" for `currentUserId`, else the first non-empty name source. */
export function getMemberDisplayName(
  member: Member,
  translate: Translate<'common'>,
  currentUserId?: string,
): string {
  if (currentUserId && member.user?.id === currentUserId) {
    return translate('homeDetail.youLabel');
  }

  return (
    firstNonBlank(
      member.displayName,
      member.user?.displayName,
      member.user?.profile?.displayName,
      member.user?.email?.split('@')[0],
      member.user?.email,
    ) ?? translate('labels.unknown')
  );
}
