import { requirePlatform } from '#platform/install';
import type { InstallReferral } from '#platform/ports';
import { useStore } from '#store';
import { storage } from '#store/deviceStorage';
import { useInstallReferralStore } from '#store/installReferralStore';
import { Telemetry } from '#services/telemetry';
import { FRESH_INSTALL_MS } from '#domain/acquisition';
import {
  registrationAcquisition,
  startInstallReferral,
} from '../installReferral';

const NOW = Date.UTC(2026, 11, 2, 12);

describe('startInstallReferral', () => {
  let read: jest.SpyInstance<Promise<InstallReferral | null>, []>;
  let openedEmpty: jest.SpyInstance<boolean, []>;

  const referral = (referrer: string, ageMs = 60_000): InstallReferral => ({
    referrer,
    installBeganAt: NOW - ageMs,
  });
  const playUnavailable = () =>
    read.mockRejectedValueOnce(new Error('Play answered 1'));
  const laterLaunch = (afterMs: number) => {
    openedEmpty.mockReturnValue(false);
    jest.spyOn(Date, 'now').mockReturnValue(NOW + afterMs);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    useInstallReferralStore.setState({
      checked: false,
      firstAskedAt: null,
      acquisition: null,
      pendingJoin: null,
      attributedUserId: null,
    });
    useStore.setState({ user: null, accessToken: null });
    read = jest.spyOn(requirePlatform('installReferrer'), 'read');
    // A fresh install's first launch opens an empty store.
    openedEmpty = jest
      .spyOn(storage, 'openedWithEmptyStore')
      .mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('marks the install read, whatever the referrer said', async () => {
    read.mockResolvedValue(null);
    await startInstallReferral();
    expect(useInstallReferralStore.getState().checked).toBe(true);
  });

  it('records a fresh install once, and its labels', async () => {
    read.mockResolvedValue(
      referral('utm_source=reddit&utm_medium=social&utm_campaign=launch'),
    );

    await Promise.all([startInstallReferral(), startInstallReferral()]);
    await startInstallReferral();

    expect(read).toHaveBeenCalledTimes(1);
    expect(useInstallReferralStore.getState().acquisition).toEqual({
      source: 'reddit',
      medium: 'social',
      campaign: 'launch',
    });
    expect(Telemetry.trackEvent).toHaveBeenCalledWith('install_attributed', {
      acq_source: 'reddit',
      acq_medium: 'social',
    });
  });

  it('holds an invite link’s join for the first sign-in', async () => {
    read.mockResolvedValue(
      referral('utm_source=invite&utm_medium=join-home&utm_content=HOME1'),
    );

    await startInstallReferral();

    expect(useInstallReferralStore.getState().pendingJoin).toEqual({
      type: 'join_home',
      code: 'HOME1',
    });
  });

  it('reads nothing after an update, which would find its old referral', async () => {
    openedEmpty.mockReturnValue(false);
    read.mockResolvedValue(
      referral('utm_source=invite&utm_medium=join-home&utm_content=HOME1'),
    );

    await startInstallReferral();

    expect(read).not.toHaveBeenCalled();
    expect(useInstallReferralStore.getState()).toMatchObject({
      checked: true,
      acquisition: null,
      pendingJoin: null,
    });
    expect(Telemetry.trackEvent).not.toHaveBeenCalled();
  });

  it('ignores an install begun too long before its first launch, as after cleared data', async () => {
    read.mockResolvedValue(
      referral('utm_source=reddit&utm_medium=social', FRESH_INSTALL_MS + 1),
    );

    await startInstallReferral();
    await startInstallReferral();

    expect(read).toHaveBeenCalledTimes(1);
    expect(useInstallReferralStore.getState().acquisition).toBeNull();
    expect(Telemetry.trackEvent).not.toHaveBeenCalled();
  });

  it('settles a host whose store keeps no referrer', async () => {
    read.mockResolvedValue(null);

    await startInstallReferral();

    expect(useInstallReferralStore.getState().acquisition).toBeNull();
    expect(Telemetry.trackEvent).not.toHaveBeenCalled();
  });

  describe('when Play cannot answer', () => {
    it('asks again on a later launch, and keeps the join for an account signed in since', async () => {
      playUnavailable();
      await startInstallReferral();
      expect(useInstallReferralStore.getState()).toMatchObject({
        checked: false,
        firstAskedAt: NOW,
      });

      laterLaunch(24 * 60 * 60 * 1000);
      useStore.setState({
        user: {
          id: 'u1',
          email: 'a@b.c',
          isEmailVerified: false,
          isOnboarded: false,
        },
        accessToken: 'token',
      });
      read.mockResolvedValue(
        referral('utm_source=invite&utm_medium=join-list&utm_content=L1'),
      );
      await startInstallReferral();

      expect(useInstallReferralStore.getState()).toMatchObject({
        checked: true,
        acquisition: { source: 'invite', medium: 'join-list', campaign: null },
        pendingJoin: { type: 'join_list', code: 'L1' },
      });
    });

    it('stops asking once the install is no longer fresh', async () => {
      playUnavailable();
      await startInstallReferral();

      laterLaunch(FRESH_INSTALL_MS + 1);
      playUnavailable();
      await startInstallReferral();

      expect(useInstallReferralStore.getState().checked).toBe(true);
      expect(Telemetry.trackEvent).not.toHaveBeenCalled();
    });
  });

  it('lets a later call read again after a failure', async () => {
    openedEmpty.mockImplementationOnce(() => {
      throw new Error('store closed');
    });
    read.mockResolvedValue(referral('utm_source=reddit'));

    await expect(startInstallReferral()).resolves.toBeUndefined();
    await startInstallReferral();

    expect(useInstallReferralStore.getState().acquisition?.source).toBe(
      'reddit',
    );
  });
});

describe('registrationAcquisition', () => {
  const acquisition = { source: 'reddit', medium: 'social', campaign: null };

  beforeEach(() => {
    useStore.setState({ userConsent: null, usageOptInRequired: false });
    useInstallReferralStore.setState({ acquisition, attributedUserId: null });
  });

  it("states the install's source for its first sign-up", () => {
    expect(registrationAcquisition()).toEqual(acquisition);
  });

  it('states none once an account on this install signed up with it', () => {
    useInstallReferralStore.setState({ attributedUserId: 'u1' });
    expect(registrationAcquisition()).toBeNull();
  });

  it.each([
    { userConsent: false, usageOptInRequired: false, states: null },
    { userConsent: null, usageOptInRequired: true, states: null },
    { userConsent: true, usageOptInRequired: true, states: acquisition },
  ])('states it only with consent: %o', ({ states, ...consent }) => {
    useStore.setState(consent);
    expect(registrationAcquisition()).toEqual(states);
  });
});
