import {
  DeleteHomeDocument,
  DeleteHomeInviteDocument,
  EnableHomeJoinLinkDocument,
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  LeaveHomeDocument,
  RemoveMemberDocument,
  TransferHomeOwnershipDocument,
  UpdateHomeJoinCodeDocument,
  UpdateMembershipDocument,
} from '#operations/home/home.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const HOME_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(DeleteHomeDocument, { needs: 'membership' }),
  defineOnlineWrite(DeleteHomeInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(EnableHomeJoinLinkDocument, { needs: 'membership' }),
  defineOnlineWrite(InviteToHomeDocument, { needs: 'membership' }),
  defineOnlineWrite(JoinHomeByCodeDocument, { needs: 'membership' }),
  defineOnlineWrite(LeaveHomeDocument, { needs: 'membership' }),
  defineOnlineWrite(RemoveMemberDocument, { needs: 'membership' }),
  defineOnlineWrite(TransferHomeOwnershipDocument, { needs: 'membership' }),
  defineOnlineWrite(UpdateHomeJoinCodeDocument, { needs: 'membership' }),
  defineOnlineWrite(UpdateMembershipDocument, { needs: 'membership' }),
];
