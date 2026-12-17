import type { ReactElement } from 'react';
import type { RefreshControlProps } from 'react-native';
import { act, type screen } from '@testing-library/react-native';

/**
 * Pulls a scroll view down to refresh it, as RNTL 14.1's `user.pullToRefresh`
 * does: it calls the `onRefresh` of the host's `refreshControl`, and does
 * nothing when there is none. RNTL 13 has no pull.
 */
export async function pullToRefresh(
  scrollView: ReturnType<typeof screen.getByTestId>,
): Promise<void> {
  const control: ReactElement<RefreshControlProps> | undefined =
    scrollView.props.refreshControl;
  // A pull, like React Native, ignores what `onRefresh` returns.
  await act(async () => {
    void control?.props.onRefresh?.();
  });
}
