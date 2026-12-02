import { Telemetry } from '#services/telemetry';
import { useInstallReferralStore } from '#store/installReferralStore';
import { sourceLabel } from './acquisition';

/** A new account's steps to activation; each names where its install came from. */
export type FunnelStep =
  | 'signup_completed'
  | 'onboarding_completed'
  | 'activation_reached';

export function trackFunnelStep(step: FunnelStep, method?: string): void {
  Telemetry.trackEvent(step, {
    ...(method ? { method } : {}),
    acq_source: sourceLabel(useInstallReferralStore.getState().acquisition),
  });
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

/** `link`: a join link (or one carried through the install); `code`: typed. */
export function trackJoined(
  target: InviteTarget,
  method: 'link' | 'code' | 'email',
): void {
  Telemetry.trackEvent(target === 'home' ? 'home_joined' : 'list_joined', {
    method,
  });
}
