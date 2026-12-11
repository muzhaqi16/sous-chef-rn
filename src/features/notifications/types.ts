import type { NotificationCopyData } from '#features/notifications/domain/notification';

/** A pending invite as the acceptance modal and its action handler see it. */
export interface InvitationData {
  type: 'HOME_INVITE' | 'SHOPPING_LIST_INVITE';
  id: string;
  inviterName?: string;
  /** Home name or shopping list name. */
  entityName: string;
  /** The invite the notification names. */
  inviteId?: string;
  token?: string;
  /** What the dialog's copy reads. */
  data: NotificationCopyData | null;
  /** Set by the accept flow so the caller can select the home it just joined. */
  acceptedHomeId?: string;
}
