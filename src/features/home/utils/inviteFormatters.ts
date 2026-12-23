import type { InviteStatus } from '#entities/home/domain/home';
import type { Translate } from '#i18n/types';
import { firstNonBlank } from '#domain/firstNonBlank';

/** The `theme.colors.status` key an invite's border and badge fill are drawn in. */
export type InviteStatusKey = 'pending' | 'accepted' | 'declined' | 'expired';

export function getInviteStatusKey(status: InviteStatus): InviteStatusKey {
  switch (status) {
    case 'PENDING':
      return 'pending';
    case 'ACCEPTED':
      return 'accepted';
    case 'DECLINED':
      return 'declined';
    case 'EXPIRED':
    case 'REVOKED':
    case 'USED':
      return 'expired';
  }
}

export function formatInviteStatus(
  status: InviteStatus,
  t: Translate<'home'>,
): string {
  return t(`inviteStatus.${status}`);
}

/** The recipient's name, else the email's local part, else the whole email. */
export function getInviteDisplayName(
  invite: {
    recipientName?: string | null;
    email?: string | null;
  },
  t: Translate<'home'>,
): string {
  return (
    firstNonBlank(
      invite.recipientName,
      invite.email?.split('@')[0],
      invite.email,
    ) ?? t('labels.unknown')
  );
}
