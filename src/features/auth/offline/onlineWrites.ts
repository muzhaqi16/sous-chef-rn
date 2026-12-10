import {
  RequestPasswordResetDocument,
  ResendVerificationEmailDocument,
  ResetPasswordDocument,
  ValidatePasswordResetTokenDocument,
  VerifyEmailDocument,
} from '#operations/auth/auth.generated';
import {
  defineOnlineWrite,
  type OnlineWrite,
} from '#apollo/pendingWrites/defineOnlineWrite';

export const AUTH_ONLINE_WRITES: readonly OnlineWrite[] = [
  defineOnlineWrite(RequestPasswordResetDocument, { needs: 'identity' }),
  defineOnlineWrite(ResendVerificationEmailDocument, { needs: 'identity' }),
  defineOnlineWrite(ResetPasswordDocument, { needs: 'identity' }),
  defineOnlineWrite(ValidatePasswordResetTokenDocument, { needs: 'identity' }),
  defineOnlineWrite(VerifyEmailDocument, { needs: 'identity' }),
];
