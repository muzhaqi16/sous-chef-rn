import { useMutation } from '@apollo/client/react';
import {
  VerifyEmailDocument,
  ResendVerificationEmailDocument,
} from '#operations/auth/auth.generated';
import { ErrorCode } from '#graphql/generated/schemaTypes';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';
import { useAccountUser, useUpdateUser } from '#store/useAppStore';
import { useRereadAccount } from '#entities/account/accountData';

/**
 * `refused`: the server ruled against this code or link, so the reader can act
 * on it. `failed`: it never ruled. `body` is localized copy in both. `userId`
 * is the account verified, which a link need not share with the signed-in one;
 * null when the server named none.
 */
export type VerifyEmailOutcome =
  | { status: 'verified'; userId: string | null }
  | { status: 'refused'; body: string }
  | { status: 'failed'; body: string };

export type ResendVerificationOutcome =
  | { status: 'sent' }
  | { status: 'failed'; body: string };

/**
 * Spend a verification code, and ask for a fresh one. A spent code or link is
 * refused like a wrong one, so a refusal while signed in re-reads whether the
 * account is verified; resend always answers success. The signed-in account is
 * marked verified here, and only where it is the one that was.
 */
export function useVerifyEmail() {
  const { t } = useTranslation('auth');
  const [verifyEmail] = useMutation(VerifyEmailDocument);
  const [resendVerificationEmail] = useMutation(
    ResendVerificationEmailDocument,
  );
  const rereadAccount = useRereadAccount();
  const signedInUserId = useAccountUser()?.id;
  const updateUser = useUpdateUser();

  const verifiedAs = (userId: string | null): VerifyEmailOutcome => {
    // A patch: `updateUser` assigns onto the user, and re-assigning every field
    // would republish an identical one.
    if (userId && userId === signedInUserId) {
      updateUser({ isEmailVerified: true });
    }
    return { status: 'verified', userId };
  };

  // The signed-in account, when the server holds it verified now. A failed
  // read cannot show the account verified.
  const verifiedSignedInUserId = async (): Promise<string | null> => {
    if (!signedInUserId) return null;
    const account = await rereadAccount();
    return account?.id === signedInUserId && account.isEmailVerified
      ? account.id
      : null;
  };

  return {
    // `email` is REQUIRED alongside a 6-digit code — the code is matched only
    // against that account's pending verification. The emailed link's token
    // carries its own identity and needs none. `invalidCopy` is the caller's
    // sentence for a refused code or link.
    verifyEmail: async (
      code: string,
      email?: string | null,
      invalidCopy?: string,
    ): Promise<VerifyEmailOutcome> => {
      const fallback = t('errors.codes.genericRetry');
      const settled = await settleMutation(
        () => verifyEmail({ variables: { input: { code, email } } }),
        {
          document: VerifyEmailDocument,
          fallback,
          present: 'none',
          // The only validation refusal `verifyEmail` returns is a bad code:
          // the server collapses wrong, spent and expired into it.
          copy: invalidCopy
            ? {
                [ErrorCode.ValidationFailed]: {
                  title: t('labels.error'),
                  body: invalidCopy,
                },
              }
            : undefined,
        },
      );

      if (settled.status === 'applied') {
        return verifiedAs(appliedPayload(settled.data)?.user.id ?? null);
      }
      const body = settled.failure?.body ?? fallback;
      // A refusal member in `data` is the server's ruling on this code.
      if (!settled.data?.verifyEmail) return { status: 'failed', body };
      if (settled.failure?.code === ErrorCode.ValidationFailed) {
        const userId = await verifiedSignedInUserId();
        if (userId) return verifiedAs(userId);
      }
      return { status: 'refused', body };
    },
    resendVerificationEmail: async (
      email: string,
    ): Promise<ResendVerificationOutcome> => {
      const settled = await settleMutation(
        () => resendVerificationEmail({ variables: { input: { email } } }),
        {
          document: ResendVerificationEmailDocument,
          fallback: t('auth.resendVerificationFailed'),
          present: 'none',
        },
      );
      if (!settled.failure) return { status: 'sent' };
      return { status: 'failed', body: settled.failure.body };
    },
  };
}
