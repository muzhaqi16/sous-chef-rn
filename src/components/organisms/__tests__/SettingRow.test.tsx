import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { object, string } from 'yup';
import { SettingRow, type SettingItem } from '../SettingRow';
import { Text } from '#components/atoms/Text';

const mockTextEditSheet = jest.fn<null, [Record<string, unknown>]>(() => null);
jest.mock(
  '#components/organisms/TextEditBottomSheet/TextEditBottomSheet',
  () => ({
    TextEditBottomSheet: (props: Record<string, unknown>) =>
      mockTextEditSheet(props),
  }),
);

describe('SettingRow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders label for info type item', () => {
    const item: SettingItem = {
      key: 'email',
      label: 'Email',
      type: 'info',
      value: 'test@test.com',
      icon: <Text>M</Text>,
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);
    expect(screen.getByText('Email')).toBeTruthy();
  });

  it('displays value for info type item', () => {
    const item: SettingItem = {
      key: 'email',
      label: 'Email',
      type: 'info',
      value: 'test@test.com',
      icon: <Text>M</Text>,
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);
    expect(screen.getByText('test@test.com')).toBeTruthy();
  });

  it('renders switch for switch type item', () => {
    const item: SettingItem = {
      key: 'notifications',
      label: 'Notifications',
      type: 'switch',
      value: true,
      icon: <Text>N</Text>,
      onPress: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={false} />);
    expect(screen.getByText('Notifications')).toBeTruthy();
  });

  it('calls onPress for action type item', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const item: SettingItem = {
      key: 'logout',
      label: 'Log Out',
      type: 'action',
      icon: <Text>L</Text>,
      onPress,
    };
    render(<SettingRow item={item} isFirst={false} isLast={true} />);
    await user.press(screen.getByText('Log Out'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // The row reports itself disabled to assistive technology and greys its
  // switch, so its label area must not still run the action.
  it("does not run a disabled row's action when its label is pressed", async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const item: SettingItem = {
      key: 'biometricAuthentication',
      label: 'Face ID',
      type: 'switch',
      icon: <Text>B</Text>,
      disabled: true,
      value: false,
      onPress,
    };
    render(<SettingRow item={item} isFirst={false} isLast={true} />);

    await user.press(screen.getByText('Face ID'));

    expect(onPress).not.toHaveBeenCalled();
  });

  it('runs the action once the row is no longer disabled', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const item: SettingItem = {
      key: 'biometricAuthentication',
      label: 'Face ID',
      type: 'action',
      icon: <Text>B</Text>,
      disabled: false,
      onPress,
    };
    render(<SettingRow item={item} isFirst={false} isLast={true} />);

    await user.press(screen.getByText('Face ID'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('renders modal type with selected option label', () => {
    const item: SettingItem = {
      key: 'theme',
      label: 'Theme',
      type: 'modal',
      value: 'dark',
      icon: <Text>T</Text>,
      options: [
        { label: 'Light', value: 'light' },
        { label: 'Dark', value: 'dark' },
      ],
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);
    // "Theme" appears in both row label and bottom sheet title
    expect(screen.getAllByText('Theme').length).toBeGreaterThanOrEqual(1);
    // "Dark" appears in selected value display and as an option in the sheet
    expect(screen.getAllByText('Dark').length).toBeGreaterThanOrEqual(1);
  });

  // An action runs where it is (Log Out), so it promises no screen to open.
  it('gives an action row no "Tap to open" hint', () => {
    const item: SettingItem = {
      key: 'logout',
      label: 'Log Out',
      type: 'action',
      onPress: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);

    expect(screen.getByLabelText('Log Out').props.accessibilityHint).toBe(
      undefined,
    );
  });

  it('tells a navigation row it opens a screen', () => {
    const item: SettingItem = {
      key: 'profile',
      label: 'Profile',
      type: 'navigation',
      onPress: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);

    expect(screen.getByLabelText('Profile').props.accessibilityHint).toBe(
      'Tap to open',
    );
  });

  it('renders navigation type with chevron', () => {
    const item: SettingItem = {
      key: 'profile',
      label: 'Profile',
      type: 'navigation',
      icon: <Text>P</Text>,
      onPress: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);
    expect(screen.getByText('Profile')).toBeTruthy();
  });

  // The row is the switch: one element to a screen reader, its state checked.
  it('is a switch row that a screen reader meets once', () => {
    const item: SettingItem = {
      key: 'notifications',
      label: 'Notifications',
      type: 'switch',
      value: true,
      icon: <Text>N</Text>,
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);

    const row = screen.getByRole('switch', { name: 'Notifications' });
    expect(row).toBeChecked();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(row).toHaveProp('testID', 'profile-notifications-switch');
  });

  it('toggles a switch row pressed anywhere, its label included', async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    const item: SettingItem = {
      key: 'notifications',
      label: 'Notifications',
      type: 'switch',
      value: false,
      onPress,
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);

    await user.press(screen.getByText('Notifications'));

    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // The row's label stands in for everything inside it, the subtitle too.
  it('reads its subtitle in its label, leaving the hint to what a tap does', () => {
    const item: SettingItem = {
      key: 'phone',
      label: 'Phone',
      type: 'text',
      subtitle: 'Only you can see it',
      value: '',
      onSave: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);

    expect(screen.getByText('Only you can see it')).toBeTruthy();
    const row = screen.getByLabelText('Phone, Only you can see it, not set');
    expect(row.props.accessibilityHint).toBe('Tap to edit');
  });

  it('hands its edit sheet the keypad, lines and schema the row states', () => {
    const schema = object({ phone: string() });
    const item: SettingItem = {
      key: 'phone',
      label: 'Phone',
      type: 'text',
      value: '',
      keyboardType: 'phone-pad',
      multiline: false,
      validationSchema: schema,
      onSave: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);

    expect(mockTextEditSheet.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        fieldKey: 'phone',
        keyboardType: 'phone-pad',
        multiline: false,
        validationSchema: schema,
      }),
    );
  });

  it('renders text type with pencil edit indicator', () => {
    const item: SettingItem = {
      key: 'name',
      label: 'Name',
      type: 'text',
      value: 'John',
      icon: <Text>N</Text>,
      onSave: jest.fn(),
    };
    render(<SettingRow item={item} isFirst={true} isLast={true} />);
    expect(screen.getByText('Name')).toBeTruthy();
    expect(screen.getByText('John')).toBeTruthy();
  });
});
