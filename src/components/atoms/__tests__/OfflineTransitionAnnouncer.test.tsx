import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { OfflineTransitionAnnouncer } from '../OfflineTransitionAnnouncer';
import type { OfflineBannerCause } from '#store/slices/networkSlice';
import { useStore } from '#store';
import { toastService } from '#services/toastService';

const shows = (offlineBannerCause: OfflineBannerCause | null) => {
  act(() => {
    useStore.setState({ offlineBannerCause });
  });
};

describe('OfflineTransitionAnnouncer', () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');

  beforeEach(() => {
    announce.mockClear();
    useStore.setState({ offlineBannerCause: null });
  });

  it('reads going offline and coming back, and shows no toast', () => {
    const toast = jest.spyOn(toastService, 'warning');
    render(<OfflineTransitionAnnouncer />);
    expect(announce).not.toHaveBeenCalled();

    shows('device-offline');
    expect(announce).toHaveBeenLastCalledWith(
      "You're offline, Changes will sync when you're back online",
    );

    shows(null);
    expect(announce).toHaveBeenLastCalledWith(
      'Back online — syncing your changes',
    );
    expect(announce).toHaveBeenCalledTimes(2);
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('reads nothing more while the cause changes and it stays offline', () => {
    shows('device-offline');
    render(<OfflineTransitionAnnouncer />);

    shows('api-unreachable');

    expect(announce).not.toHaveBeenCalled();
  });
});
