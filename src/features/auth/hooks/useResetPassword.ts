import { useMutation } from '@apollo/client/react';
import {
  ResetPasswordDocument,
  ValidatePasswordResetTokenDocument,
} from '#operations/auth/auth.generated';
import { PasswordActionStatus } from '#graphql/generated/schemaTypes';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#apollo/utils/mutationPayload';
import { useTranslation } from '#i18n';

/**
 * What the reset did. `linkRejected`: the token is spent or bad, which the
 * server reports as a status on the success payload. `field` names the input a
 * refusal was about; `body` is localized copy.
 */
export type ResetPasswordOutcome =
  | { status: 'completed' }
  | { status: 'linkRejected' }
  | { status: 'refused'; field: string | null; body: string };

/**
 * What the server ruled on a reset link's token. `unchecked`: it gave no ruling,
 * which proves the link neither good nor bad; `body` is localized copy.
 */
export type ResetLinkCheck =
  | { status: 'accepted' }
  | { status: 'rejected' }
  | { status: 'unchecked'; body: string };

/** Validate a reset link, then spend it. Nothing here throws. */
export function useResetPassword() {
  const { t } = useTranslation('auth');
  const [resetPassword] = useMutation(ResetPasswordDocument);
  const [validateToken] = useMutation(ValidatePasswordResetTokenDocument);

  return {
    resetPassword: async (
      token: string,
      newPassword: string,
    ): Promise<ResetPasswordOutcome> => {
      // `resetPassword` is capped at 5/hour, and the limit's copy names the wait.
      const settled = await settleMutation(
        () => resetPassword({ variables: { input: { token, newPassword } } }),
        {
          document: ResetPasswordDocument,
          fallback: t('auth.resetPasswordFailedFallback'),
          present: 'none',
        },
      );
      if (settled.failure) {
        return {
          status: 'refused',
          field: settled.failure.field,
          body: settled.failure.body,
        };
      }
      const payload = appliedPayload(settled.data);
      if (payload?.status === PasswordActionStatus.Completed) {
        return { status: 'completed' };
      }
      if (payload?.status === PasswordActionStatus.InvalidOrExpired) {
        return { status: 'linkRejected' };
      }
      return {
        status: 'refused',
        field: null,
        body: t('errors.resetPasswordFailed'),
      };
    },
    validateToken: async (token: string): Promise<ResetLinkCheck> => {
      const fallback = t('errors.networkError');
      const settled = await settleMutation(
        () => validateToken({ variables: { input: { token } } }),
        {
          document: ValidatePasswordResetTokenDocument,
          fallback,
          present: 'none',
        },
      );
      const payload = appliedPayload(settled.data);
      if (payload) {
        return payload.status === PasswordActionStatus.InvalidOrExpired
          ? { status: 'rejected' }
          : { status: 'accepted' };
      }
      return settled.failure?.refusal?.standing
        ? { status: 'rejected' }
        : { status: 'unchecked', body: settled.failure?.body ?? fallback };
    },
  };
}

/** The reset call `useResetPassword` returns, for callers that pass it on. */
export type ResetPasswordFn = ReturnType<
  typeof useResetPassword
>['resetPassword'];
