import type { TextTone } from '#components/atoms/Text';
import type { InviteStatus } from '#entities/home/domain/home';

export const INVITE_STATUS_TONE: Record<InviteStatus, TextTone> = {
  PENDING: 'warning',
  ACCEPTED: 'success',
  DECLINED: 'danger',
  EXPIRED: 'tertiary',
  REVOKED: 'tertiary',
  USED: 'tertiary',
};
