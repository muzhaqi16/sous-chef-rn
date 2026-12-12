import React from 'react';
import { View } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import {
  render,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { Text } from '#components/atoms/Text';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { Sheet } from '#components/templates/Sheet';
import { SettingSwitch } from '../SettingSwitch';

jest.mock('#components/atoms/Icon', () => {
  const R = require('react');
  const RN = require('react-native');
  return {
    Icon: ({ name }: { name: string }) =>
      R.createElement(RN.Text, { testID: `icon-${name}` }, name),
  };
});

describe('SettingsSection', () => {
  it('renders title', () => {
    render(
      <SettingsSection title="General">
        <Text>Content</Text>
      </SettingsSection>,
    );
    expect(screen.getByText('General')).toBeTruthy();
  });

  it('renders children', () => {
    render(
      <SettingsSection title="General">
        <Text>Child Content</Text>
      </SettingsSection>,
    );
    expect(screen.getByText('Child Content')).toBeTruthy();
  });

  it('renders description when provided', () => {
    render(
      <SettingsSection title="General" description="General settings">
        <Text>Content</Text>
      </SettingsSection>,
    );
    expect(screen.getByText('General settings')).toBeTruthy();
  });

  it('does not render description when not provided', () => {
    render(
      <SettingsSection title="General">
        <Text>Content</Text>
      </SettingsSection>,
    );
    expect(screen.queryByText('General settings')).toBeNull();
  });
});

describe('SettingSwitch', () => {
  const defaultProps = {
    title: 'Push Notifications',
    value: false,
    onValueChange: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders title', () => {
    render(<SettingSwitch {...defaultProps} />);
    expect(screen.getByText('Push Notifications')).toBeTruthy();
  });

  it('renders description when provided', () => {
    render(
      <SettingSwitch
        {...defaultProps}
        description="Receive push notifications"
      />,
    );
    expect(screen.getByText('Receive push notifications')).toBeTruthy();
  });

  it('does not render description when not provided', () => {
    render(<SettingSwitch {...defaultProps} />);
    expect(screen.queryByText('Receive push notifications')).toBeNull();
  });

  // The row is the switch: one element, named by its title and description,
  // carrying the checked state and the row's testID.
  it('is one switch to a screen reader, checked as its value', () => {
    const { rerender } = render(
      <SettingSwitch
        {...defaultProps}
        description="On this phone"
        testID="my-switch"
      />,
    );

    const row = screen.getByRole('switch', {
      name: 'Push Notifications, On this phone',
    });
    expect(row).not.toBeChecked();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(screen.getByTestId('my-switch')).toBe(row);

    rerender(<SettingSwitch {...defaultProps} value testID="my-switch" />);
    expect(screen.getByTestId('my-switch')).toBeChecked();
  });

  it('toggles when its title is pressed, not only the switch', async () => {
    const user = userEvent.setup();
    render(<SettingSwitch {...defaultProps} value />);

    await user.press(screen.getByText('Push Notifications'));

    expect(defaultProps.onValueChange).toHaveBeenCalledWith(false);
  });

  it('ignores a press while disabled or saving', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<SettingSwitch {...defaultProps} disabled />);
    await user.press(screen.getByText('Push Notifications'));

    rerender(<SettingSwitch {...defaultProps} loading />);
    await user.press(screen.getByText('Push Notifications'));

    expect(defaultProps.onValueChange).not.toHaveBeenCalled();
    expect(screen.getByRole('switch')).toBeBusy();
  });

  // gorhom's sheets compete for a touch, so a row there presses through
  // RNGH's Pressable; the press still toggles it.
  it('toggles inside a sheet', async () => {
    const user = userEvent.setup();
    render(
      <Sheet visible onDismiss={jest.fn()} snapPoints={['50%']}>
        <SettingSwitch {...defaultProps} />
      </Sheet>,
    );

    await user.press(
      screen.getByRole('switch', { name: 'Push Notifications' }),
    );

    expect(defaultProps.onValueChange).toHaveBeenCalledWith(true);
  });
});

// One settings card, one surface: a switch row inside a card draws the surface
// `SettingRow` draws there; outside one it keeps its own.
describe('SettingSwitch in a settings card', () => {
  const surfaceOf = (testID: string) =>
    within(screen.getByTestId(testID))
      .UNSAFE_getAllByType(View)
      .map(view => StyleSheet.flatten(view.props.style)?.backgroundColor)
      .find(Boolean);

  const props = { title: 'Push', value: false, onValueChange: jest.fn() };

  it("takes the card's surface", () => {
    render(
      <SettingsSection title="General">
        <SettingSwitch {...props} testID="in-card" />
      </SettingsSection>,
    );
    expect(surfaceOf('in-card')).toBe(lightTheme.colors.surfaceVariant);
  });

  it('keeps its own surface outside one', () => {
    render(<SettingSwitch {...props} testID="alone" />);
    expect(surfaceOf('alone')).toBe(lightTheme.colors.surface);
  });
});
