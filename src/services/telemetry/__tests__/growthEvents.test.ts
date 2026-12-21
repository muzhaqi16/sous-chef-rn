import { Telemetry } from '#services/telemetry';
import { useStore } from '#store';
import { useInstallReferralStore } from '#store/installReferralStore';
import {
  trackFunnelStep,
  trackInviteShared,
  trackJoined,
  trackShareOffer,
} from '#services/telemetry/growthEvents';

const signedInAs = (id: string) =>
  useStore.setState({
    user: {
      id,
      email: `${id}@b.c`,
      isEmailVerified: false,
      isOnboarded: false,
    },
    accessToken: 'token',
  });

describe('growth events', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useStore.setState({ user: null, accessToken: null });
    useInstallReferralStore.setState({
      acquisition: { source: 'invite', medium: 'join-home', campaign: null },
      attributedUserId: 'u1',
    });
  });

  it('labels a funnel step with where the install came from', () => {
    signedInAs('u1');

    trackFunnelStep('signup_completed', 'email_password');

    expect(Telemetry.trackEvent).toHaveBeenCalledWith('signup_completed', {
      method: 'email_password',
      acq_source: 'invite',
    });
  });

  it('labels a step on an install with no known source none', () => {
    signedInAs('u1');
    useInstallReferralStore.setState({ acquisition: null });

    trackFunnelStep('activation_reached');

    expect(Telemetry.trackEvent).toHaveBeenCalledWith('activation_reached', {
      acq_source: 'none',
    });
  });

  it("labels another account's steps on the same install none", () => {
    signedInAs('u2');

    trackFunnelStep('onboarding_completed');

    expect(Telemetry.trackEvent).toHaveBeenCalledWith('onboarding_completed', {
      acq_source: 'none',
    });
  });

  it('counts the offer to share a list as it is shown and as it is taken', () => {
    trackShareOffer('shown');
    trackShareOffer('taken');

    expect(
      jest.mocked(Telemetry.trackEvent).mock.calls.map(([event]) => event),
    ).toEqual(['list_share_offer_shown', 'list_share_offer_taken']);
  });

  it('names an invite and a join by what they were for', () => {
    trackInviteShared('home', 'link');
    trackInviteShared('list', 'email');
    trackJoined('home', 'code');
    trackJoined('list', 'link');

    expect(Telemetry.trackEvent).toHaveBeenNthCalledWith(
      1,
      'home_invite_shared',
      { method: 'link' },
    );
    expect(Telemetry.trackEvent).toHaveBeenNthCalledWith(
      2,
      'list_invite_shared',
      { method: 'email' },
    );
    expect(Telemetry.trackEvent).toHaveBeenNthCalledWith(3, 'home_joined', {
      method: 'code',
    });
    expect(Telemetry.trackEvent).toHaveBeenNthCalledWith(4, 'list_joined', {
      method: 'link',
    });
  });
});
