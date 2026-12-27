import React from 'react';
import {
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react-native';
import { useSharedValue } from 'react-native-reanimated';
import type { TabBarAddAction } from '#context/TabBarActionsContext';
import { useOverlayOpen } from '#components/providers/OverlayBackdropProvider';
import { kitTestIDs } from '#components/testIDs';
import { hardwareBack } from '#/test-utils/hardwareBack';
import { AddMenu } from '../AddMenu';

const action = (
  key: string,
  overrides: Partial<TabBarAddAction> = {},
): TabBarAddAction => ({
  key,
  label: key,
  icon: 'add',
  onPress: jest.fn(),
  testID: `entry-${key}`,
  ...overrides,
});

// Module scope: the shared value is a hook, and the compiler must see the
// component whole.
const Menu = ({
  actions,
  open = true,
  onClose,
}: {
  actions: readonly TabBarAddAction[];
  open?: boolean;
  onClose: () => void;
}) => {
  const fade = useSharedValue(open ? 1 : 0);
  return (
    <AddMenu
      actions={actions}
      open={open}
      fade={fade}
      buttonBottom={100}
      onClose={onClose}
    />
  );
};

describe('AddMenu', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('lists every action by its label, all of them in its scroller', () => {
    render(
      <Menu
        actions={[action('Link'), action('Photo'), action('Write it myself')]}
        onClose={jest.fn()}
      />,
    );

    expect(screen.getByText('Link')).toBeTruthy();
    expect(screen.getByText('Photo')).toBeTruthy();
    expect(screen.getByText('Write it myself')).toBeTruthy();
    expect(
      within(screen.getByTestId(kitTestIDs.tabBarAddMenu)).getAllByRole(
        'menuitem',
      ),
    ).toHaveLength(3);
  });

  it('closes before running the picked action', () => {
    const calls: string[] = [];
    const onClose = jest.fn(() => calls.push('close'));
    const link = action('Link', { onPress: () => calls.push('link') });
    render(<Menu actions={[link, action('Photo')]} onClose={onClose} />);

    fireEvent.press(screen.getByTestId('entry-Link'));

    expect(calls).toEqual(['close', 'link']);
  });

  it('closes on a tap outside it', () => {
    const onClose = jest.fn();
    render(
      <Menu actions={[action('Link'), action('Photo')]} onClose={onClose} />,
    );

    // Hidden from screen readers, but a tap on it still closes the menu.
    fireEvent.press(
      screen.getByTestId(kitTestIDs.tabBarAddMenuScrim, {
        includeHiddenElements: true,
      }),
    );

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on the back button and keeps the screen', () => {
    const back = hardwareBack();
    const onClose = jest.fn();
    render(
      <Menu actions={[action('Link'), action('Photo')]} onClose={onClose} />,
    );

    const handled = back.press();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(handled).toBe(true);
  });

  it('shows why an action is unavailable and does not run it', () => {
    const link = action('Link', { disabledReason: 'Needs a connection' });
    render(<Menu actions={[link, action('Photo')]} onClose={jest.fn()} />);

    expect(screen.getByText('Needs a connection')).toBeTruthy();
    expect(
      screen.getByTestId('entry-Link').props.accessibilityState,
    ).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByTestId('entry-Link'));
    expect(link.onPress).not.toHaveBeenCalled();
  });

  it('covers the screen while open, so no unasked tip opens over it, and lets touches through while closed', () => {
    const actions = [action('Link'), action('Photo')];
    const covered = renderHook(useOverlayOpen);
    render(<Menu actions={actions} onClose={jest.fn()} />);
    expect(covered.result.current).toBe(true);

    screen.rerender(
      <Menu actions={actions} open={false} onClose={jest.fn()} />,
    );
    expect(covered.result.current).toBe(false);
    expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
  });
});
