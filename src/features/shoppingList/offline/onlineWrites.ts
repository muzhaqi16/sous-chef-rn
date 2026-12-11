import {
  AcceptShoppingListInviteDocument,
  DeclineShoppingListInviteDocument,
} from '#features/shoppingList/graphql/collaboration.generated';
import {
  AddCollaboratorDocument,
  JoinShoppingListByShareCodeDocument,
  RemoveCollaboratorDocument,
  ShareShoppingListDocument,
  UpdateCollaboratorPermissionsDocument,
  UpdateCollaboratorRoleDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const LIST_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(AcceptShoppingListInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(DeclineShoppingListInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(AddCollaboratorDocument, { needs: 'membership' }),
  defineOnlineWrite(JoinShoppingListByShareCodeDocument, {
    needs: 'membership',
  }),
  defineOnlineWrite(RemoveCollaboratorDocument, { needs: 'membership' }),
  defineOnlineWrite(ShareShoppingListDocument, { needs: 'membership' }),
  defineOnlineWrite(UpdateCollaboratorPermissionsDocument, {
    needs: 'membership',
  }),
  defineOnlineWrite(UpdateCollaboratorRoleDocument, { needs: 'membership' }),
];
