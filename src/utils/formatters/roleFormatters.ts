import type { MembershipRole } from '#entities/home/domain/home';
import type { Translate } from '#i18n/types';
import { unknownMember } from '#utils/closedEnum';

export function formatRole(
  role: MembershipRole,
  translate: Translate<'common'>,
): string {
  switch (role) {
    case 'OWNER':
      return translate('labels.owner');
    case 'ADMIN':
      return translate('labels.admin');
    case 'MEMBER':
      return translate('labels.member');
    case 'GUEST':
      return translate('labels.guest');
    default:
      unknownMember(role, 'membership role');
      return translate('labels.member');
  }
}
