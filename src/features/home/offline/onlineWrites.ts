import {
  AcceptHomeInviteDocument,
  DeclineHomeInviteDocument,
  DeleteHomeDocument,
  DeleteHomeInviteDocument,
  DisableHomeJoinLinkDocument,
  EnableHomeJoinLinkDocument,
  InviteToHomeDocument,
  JoinHomeByCodeDocument,
  LeaveHomeDocument,
  RemoveMemberDocument,
  TransferHomeOwnershipDocument,
  RotateHomeJoinCodeDocument,
  UpdateMembershipDocument,
} from '#operations/home/home.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const HOME_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(AcceptHomeInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(DeclineHomeInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(DeleteHomeDocument, { needs: 'membership' }),
  defineOnlineWrite(DeleteHomeInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(DisableHomeJoinLinkDocument, { needs: 'membership' }),
  defineOnlineWrite(EnableHomeJoinLinkDocument, { needs: 'membership' }),
  defineOnlineWrite(InviteToHomeDocument, { needs: 'membership' }),
  defineOnlineWrite(JoinHomeByCodeDocument, { needs: 'membership' }),
  defineOnlineWrite(LeaveHomeDocument, { needs: 'membership' }),
  defineOnlineWrite(RemoveMemberDocument, { needs: 'membership' }),
  defineOnlineWrite(TransferHomeOwnershipDocument, { needs: 'membership' }),
  defineOnlineWrite(RotateHomeJoinCodeDocument, { needs: 'membership' }),
  defineOnlineWrite(UpdateMembershipDocument, { needs: 'membership' }),
];
