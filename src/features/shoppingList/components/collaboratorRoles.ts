import type { CollaboratorRole } from '#entities/shoppingList/domain/collaborator';
import type { IconName } from '#components/atoms/Icon';

export const ROLE_ICONS: Record<CollaboratorRole, IconName> = {
  VIEWER: 'eye-outline',
  SHOPPER: 'cart-outline',
  CONTRIBUTOR: 'add-circle-outline',
  EDITOR: 'create-outline',
  ADMIN: 'settings-outline',
  OWNER: 'star',
};
