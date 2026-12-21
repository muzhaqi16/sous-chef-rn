import type { NavigationState } from './slices/appSlice';
import type { User } from './slices/authSlice';

/** What says where a person goes on to; `user` is the person, account or not. */
interface WayIn {
  readonly user: Pick<User, 'isEmailVerified' | 'isOnboarded'> | null;
  /** They put off verifying their email; opening that step again ends it. */
  readonly verificationSkipped: boolean;
  readonly withoutAccount: boolean;
  /** The phone's own rows are on their way to the account signed in to. */
  readonly uploading: boolean;
}

/**
 * The stage a person's sign-in goes on to, or a launch opens on. Not the
 * `biometric_setup` step, which only a sign-in that was just typed offers.
 */
export function resolveNavTarget({
  user,
  verificationSkipped,
  withoutAccount,
  uploading,
}: WayIn): NavigationState {
  if (!user) return 'auth';
  if (uploading) return 'device_upload';
  // No account, so no email to verify.
  if (!withoutAccount && !user.isEmailVerified && !verificationSkipped) {
    return 'verification';
  }
  return user.isOnboarded ? 'main_app' : 'onboarding';
}
