import type { TranslationKey } from '#i18n';
import type { Translate } from '#i18n/types';
import type {
  CollaboratorRole,
  CollaboratorStatus,
  ListCollaborator,
} from '#entities/shoppingList/domain/collaborator';
import type { ListRight } from '#features/shoppingList/domain/shoppingListPermissions';
import { formatShortDate } from '#utils/formatters/date';

type T = Translate<'shoppingList'>;

const ROLE_DESCRIPTION_KEYS: Record<
  CollaboratorRole,
  TranslationKey<'shoppingList'>
> = {
  VIEWER: 'collaboratorRoles.descriptions.viewer',
  SHOPPER: 'collaboratorRoles.descriptions.shopper',
  CONTRIBUTOR: 'collaboratorRoles.descriptions.contributor',
  EDITOR: 'collaboratorRoles.descriptions.editor',
  ADMIN: 'collaboratorRoles.descriptions.admin',
  OWNER: 'collaboratorRoles.descriptions.owner',
};

const RIGHT_KEYS: Record<ListRight, TranslationKey<'shoppingList'>> = {
  canView: 'collaboratorRoles.permissions.viewItems',
  canAddItems: 'collaboratorRoles.permissions.addItems',
  canEditItems: 'collaboratorRoles.permissions.editItems',
  canRemoveItems: 'collaboratorRoles.permissions.removeItems',
  canMarkPurchased: 'collaboratorRoles.permissions.markPurchased',
  canInviteOthers: 'collaboratorRoles.permissions.inviteOthers',
};

export const roleDescription = (role: CollaboratorRole, t: T): string =>
  t(ROLE_DESCRIPTION_KEYS[role]);

export const rightText = (right: ListRight, t: T): string =>
  t(RIGHT_KEYS[right]);

const statusText = (status: CollaboratorStatus, t: T): string | undefined => {
  switch (status) {
    case 'ACTIVE':
      return t('shoppingListScreens.statusActive');
    case 'PENDING':
      return t('shoppingListScreens.statusInvited');
    case 'REMOVED':
      return t('shoppingListScreens.statusRemoved');
  }
};

/** Where a share stands and when it was sent; a waiting invite's date says both. */
export function shareStatusText(
  { status, sentAt }: Pick<ListCollaborator, 'status' | 'sentAt'>,
  t: T,
): string {
  const invitedOn = sentAt
    ? t('shoppingListScreens.invitedOn', {
        date: formatShortDate(new Date(sentAt)),
      })
    : null;
  if (status === 'PENDING' && invitedOn) return invitedOn;
  return [statusText(status, t), invitedOn].filter(Boolean).join(' · ');
}
