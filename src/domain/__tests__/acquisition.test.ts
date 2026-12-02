import { requirePlatform } from '#platform/install';
import type { InstallReferral } from '#platform/ports';
import { useStore } from '#store';
import { storage } from '#store/deviceStorage';
import { useInstallReferralStore } from '#store/installReferralStore';
import { Telemetry } from '#services/telemetry';
import {
  FRESH_INSTALL_MS,
  mediumLabel,
  readReferrer,
  registrationAcquisition,
  sourceLabel,
  startInstallReferral,
  TAG_MAX_LENGTH,
} from '#domain/acquisition';

const NOW = Date.UTC(2026, 11, 2, 12);

describe('readReferrer', () => {
  it("reads Play's own tags on an organic install", () => {
    expect(readReferrer('utm_source=google-play&utm_medium=organic')).toEqual({
      acquisition: { source: 'google-play', medium: 'organic', campaign: null },
      join: null,
    });
  });

  it('reads a campaign link, lowercased and trimmed', () => {
    expect(
      readReferrer(
        'utm_source=Reddit&utm_medium=social&utm_campaign=%20EatCheap-202612%20',
      ).acquisition,
    ).toEqual({
      source: 'reddit',
      medium: 'social',
      campaign: 'eatcheap-202612',
    });
  });

  it('carries the join an invite link made, keeping the code as written', () => {
    expect(
      readReferrer(
        'utm_source=invite&utm_medium=join-home&utm_content=Ab%26C%3D1',
      ).join,
    ).toEqual({ type: 'join_home', code: 'Ab&C=1' });
    expect(
      readReferrer('utm_source=invite&utm_medium=join-list&utm_content=L1')
        .join,
    ).toEqual({ type: 'join_list', code: 'L1' });
  });

  it('carries the list a home join link names, and none for a list join', () => {
    expect(
      readReferrer(
        'utm_source=invite&utm_medium=join-home&utm_content=H1&list=list-7',
      ).join,
    ).toEqual({ type: 'join_home', code: 'H1', landingListId: 'list-7' });
    expect(
      readReferrer(
        'utm_source=invite&utm_medium=join-list&utm_content=L1&list=list-7',
      ).join,
    ).toEqual({ type: 'join_list', code: 'L1' });
  });

  it('makes no join from a link that is not an invite to join', () => {
    expect(
      readReferrer('utm_source=invite&utm_medium=email-invite&utm_content=X')
        .join,
    ).toBeNull();
    expect(
      readReferrer('utm_source=reddit&utm_medium=join-home&utm_content=X').join,
    ).toBeNull();
    expect(
      readReferrer('utm_source=invite&utm_medium=join-home').join,
    ).toBeNull();
  });

  it('drops a pair whose escape is malformed, and keeps the rest', () => {
    expect(
      readReferrer('utm_source=reddit&utm_campaign=%E0%A4%A&utm_medium=social')
        .acquisition,
    ).toEqual({ source: 'reddit', medium: 'social', campaign: null });
  });

  it('caps every tag at what the API accepts, and never the join code', () => {
    const long = 'a'.repeat(TAG_MAX_LENGTH + 10);
    const { acquisition, join } = readReferrer(
      `utm_source=invite&utm_medium=join-list&utm_campaign=${long}&utm_content=${long}`,
    );
    expect(acquisition?.campaign).toHaveLength(TAG_MAX_LENGTH);
    expect(join?.code).toBe(long);
  });

  it("reads Play's (not set) placeholder as no tag", () => {
    expect(
      readReferrer('utm_source=(not%20set)&utm_medium=(not+set)').acquisition,
    ).toBeNull();
    expect(
      readReferrer('utm_source=reddit&utm_medium=(not%20set)').acquisition,
    ).toEqual({ source: 'reddit', medium: null, campaign: null });
  });

  it('cuts a tag by characters, never inside one', () => {
    const { acquisition } = readReferrer(
      `utm_source=reddit&utm_campaign=${encodeURIComponent('😀'.repeat(70))}`,
    );
    expect(acquisition?.campaign).toBe('😀'.repeat(TAG_MAX_LENGTH));
  });

  it('names no source for an empty or untagged referrer', () => {
    expect(readReferrer('')).toEqual({ acquisition: null, join: null });
    expect(readReferrer('gclid=abc')).toEqual({
      acquisition: null,
      join: null,
    });
  });
});

describe('metric labels', () => {
  it('passes a planned source and medium through', () => {
    const acquisition = { source: 'reddit', medium: 'social', campaign: 'x' };
    expect(sourceLabel(acquisition)).toBe('reddit');
    expect(mediumLabel(acquisition)).toBe('social');
  });

  it("names Play's own source organic", () => {
    expect(
      sourceLabel({ source: 'google-play', medium: 'organic', campaign: null }),
    ).toBe('organic');
  });

  it('bounds an unplanned tag to other, and a missing one to none', () => {
    const acquisition = { source: 'my-blog', medium: 'banner', campaign: null };
    expect(sourceLabel(acquisition)).toBe('other');
    expect(mediumLabel(acquisition)).toBe('other');
    expect(sourceLabel(null)).toBe('none');
    expect(
      mediumLabel({ source: 'reddit', medium: null, campaign: null }),
    ).toBe('none');
  });
});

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
          emailVerified: false,
          onBoarded: false,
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
    useStore.setState({ userConsent: null });
    useInstallReferralStore.setState({ acquisition, attributedUserId: null });
  });

  it("states the install's source for its first sign-up", () => {
    expect(registrationAcquisition()).toEqual(acquisition);
  });

  it('states none once an account on this install signed up with it', () => {
    useInstallReferralStore.setState({ attributedUserId: 'u1' });
    expect(registrationAcquisition()).toBeNull();
  });

  it('states none when usage data is declined', () => {
    useStore.setState({ userConsent: false });
    expect(registrationAcquisition()).toBeNull();
  });
});
