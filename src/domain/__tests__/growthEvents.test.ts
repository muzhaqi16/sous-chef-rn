import { Telemetry } from '#services/telemetry';
import { useInstallReferralStore } from '#store/installReferralStore';
import {
  trackFunnelStep,
  trackInviteShared,
  trackJoined,
} from '#domain/growthEvents';

describe('growth events', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useInstallReferralStore.setState({ acquisition: null });
  });

  it('labels a funnel step with where the install came from', () => {
    useInstallReferralStore.setState({
      acquisition: { source: 'invite', medium: 'join-home', campaign: null },
    });

    trackFunnelStep('signup_completed', 'email_password');

    expect(Telemetry.trackEvent).toHaveBeenCalledWith('signup_completed', {
      method: 'email_password',
      acq_source: 'invite',
    });
  });

  it('labels a step on an install with no known source none', () => {
    trackFunnelStep('activation_reached');

    expect(Telemetry.trackEvent).toHaveBeenCalledWith('activation_reached', {
      acq_source: 'none',
    });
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
