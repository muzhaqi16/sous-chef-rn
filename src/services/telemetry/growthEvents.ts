import { Telemetry } from '#services/telemetry';
import { sourceLabel } from '#domain/acquisition';
import { accountAcquisition } from './installReferral';

/**
 * A new account's steps to activation; each names where its install came from,
 * `none` for an account another sign-up on the install made.
 */
export type FunnelStep =
  | 'signup_completed'
  | 'onboarding_completed'
  | 'activation_reached';

export function trackFunnelStep(step: FunnelStep): void {
  const acquired = { acq_source: sourceLabel(accountAcquisition()) };
  if (step === 'signup_completed') {
    Telemetry.trackEvent(step, { method: 'email_password', ...acquired });
    return;
  }
  Telemetry.trackEvent(step, acquired);
}

export type InviteTarget = 'home' | 'list';

/**
 * `link`: a join link shared, as the share sheet reports it (Android counts a
 * dismissed sheet). `code`: the join code copied. `email`: the API sent it.
 */
export function trackInviteShared(
  target: InviteTarget,
  method: 'link' | 'code' | 'email',
): void {
  Telemetry.trackEvent(
    target === 'home' ? 'home_invite_shared' : 'list_invite_shared',
    { method },
  );
}

/** The offer to share a list nobody else sees yet: each once per list. */
export function trackShareOffer(step: 'shown' | 'taken'): void {
  Telemetry.trackEvent(
    step === 'shown' ? 'list_share_offer_shown' : 'list_share_offer_taken',
  );
}

/** `link`: a join link (or one carried through the install); `code`: typed. */
export function trackJoined(
  target: InviteTarget,
  method: 'link' | 'code' | 'email',
): void {
  Telemetry.trackEvent(target === 'home' ? 'home_joined' : 'list_joined', {
    method,
  });
}
