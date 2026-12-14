import {
  AcceptHomeInviteDocument,
  DeclineHomeInviteDocument,
} from '#operations/home/home.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const NOTIFICATION_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(AcceptHomeInviteDocument, { needs: 'membership' }),
  defineOnlineWrite(DeclineHomeInviteDocument, { needs: 'membership' }),
];
