import { CreateUserReportDocument } from '#features/profile/hooks/useReportContent.generated';
import { ChangePasswordDocument } from '#operations/auth/auth.generated';
import { DeleteAccountDocument } from '#operations/auth/user.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const PROFILE_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(ChangePasswordDocument, { needs: 'identity' }),
  defineOnlineWrite(DeleteAccountDocument, { needs: 'accountRemoval' }),
  defineOnlineWrite(CreateUserReportDocument, { needs: 'report' }),
];
