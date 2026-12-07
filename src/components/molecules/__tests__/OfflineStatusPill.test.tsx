import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { OfflineStatusPill } from '../OfflineStatusPill';
import { useStore } from '#store';
import { toastService } from '#services/toastService';

const TITLE = "You're offline";
const DETAIL = "Changes will sync when you're back online";

describe('OfflineStatusPill', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders nothing while online', () => {
    useStore.setState({ offlineBannerCause: null });

    render(<OfflineStatusPill />);

    expect(screen.queryByTestId('offline-banner')).toBeNull();
  });

  it('is a button carrying the status as its label', () => {
    useStore.setState({ offlineBannerCause: 'device-offline' });

    render(<OfflineStatusPill />);

    const pill = screen.getByTestId('offline-banner');
    // Not a live region: every mounted header has a pill, so each would read
    // the same sentence. The app root's announcer reads the transition once.
    expect(pill.props.accessibilityLiveRegion).toBeUndefined();
    expect(pill.props.accessibilityLabel).toBe(`${TITLE}, ${DETAIL}`);
    expect(pill.props.accessibilityRole).toBe('button');
  });

  it('shows the title with the detail under it when tapped', () => {
    useStore.setState({ offlineBannerCause: 'device-offline' });

    render(<OfflineStatusPill />);
    fireEvent.press(screen.getByTestId('offline-banner'));

    expect(jest.mocked(toastService.warning)).toHaveBeenCalledWith(TITLE, {
      detail: DETAIL,
    });
  });
});
