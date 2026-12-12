import { View as HostView } from 'react-native';
import { StyleSheet } from 'react-native-unistyles';
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import type { SettingItem, SettingRowProps } from '../SettingRow';
import { SettingsSection } from '../SettingsSection';

jest.mock('../SettingRow', () => {
  const { Text, View } = require('react-native');
  return {
    SettingRow: ({ item, isFirst, isLast }: SettingRowProps) => (
      <View testID={`setting-row-${item.key}`}>
        <Text>{item.label}</Text>
        {isFirst ? <Text>first</Text> : null}
        {isLast ? <Text>last</Text> : null}
      </View>
    ),
  };
});

describe('SettingsSection', () => {
  const defaultItems: SettingItem[] = [
    { key: 'theme', label: 'Theme', type: 'navigation', onPress: jest.fn() },
    {
      key: 'language',
      label: 'Language',
      type: 'navigation',
      onPress: jest.fn(),
    },
    {
      key: 'notifications',
      label: 'Notifications',
      type: 'switch',
      value: true,
      onPress: jest.fn(),
    },
  ];

  it('renders a lone row with no heading when given no title', () => {
    render(
      <SettingsSection
        items={[
          {
            key: 'logout',
            label: 'Log Out',
            type: 'action',
            onPress: jest.fn(),
          },
        ]}
      />,
    );
    expect(screen.getByTestId('setting-row-logout')).toBeTruthy();
    expect(screen.getAllByText(/./).map(node => node.props.children)).toEqual([
      'Log Out',
      'first',
      'last',
    ]);
  });

  it('renders section title', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);
    expect(screen.getByText('Preferences')).toBeTruthy();
  });

  it('announces its title as a heading', () => {
    render(
      <SettingsSection
        title="Preferences"
        description="How the app behaves"
        items={defaultItems}
      />,
    );
    expect(
      screen.getByRole('header', { name: 'Preferences' }),
    ).toBeOnTheScreen();
    expect(screen.getAllByRole('header')).toHaveLength(1);
  });

  // Every settings screen draws its groups one way: a rounded card in the
  // page gutter, never full-bleed rows.
  it('draws its rows on a rounded card inside the gutter', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);

    const [card, ...more] = screen
      .UNSAFE_getAllByType(HostView)
      .map(view => StyleSheet.flatten(view.props.style))
      .filter(style => style?.overflow === 'hidden');
    expect(more).toEqual([]);
    expect(card?.borderRadius).toEqual(expect.any(Number));
    expect(card?.marginHorizontal).toBeUndefined();
  });

  // Each row rules its bottom edge; the card's edge is not a rule.
  it('clips the rule under its last row', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);

    const pulled = screen
      .UNSAFE_getAllByType(HostView)
      .map(view => StyleSheet.flatten(view.props.style)?.marginBottom)
      .filter(margin => typeof margin === 'number' && margin < 0);
    expect(pulled).toHaveLength(1);
  });

  it('renders all setting items', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);
    expect(screen.getByText('Theme')).toBeTruthy();
    expect(screen.getByText('Language')).toBeTruthy();
    expect(screen.getByText('Notifications')).toBeTruthy();
  });

  it('marks first and last items correctly', () => {
    render(<SettingsSection title="Settings" items={defaultItems} />);
    // First item has isFirst=true
    const firstRow = screen.getByTestId('setting-row-theme');
    expect(firstRow).toBeTruthy();
    // Last item has isLast=true
    const lastRow = screen.getByTestId('setting-row-notifications');
    expect(lastRow).toBeTruthy();
  });

  it('renders a single item as both first and last', () => {
    const singleItem: SettingItem[] = [
      { key: 'about', label: 'About', type: 'navigation', onPress: jest.fn() },
    ];
    render(<SettingsSection title="Info" items={singleItem} />);
    expect(screen.getByText('About')).toBeTruthy();
    // Single item should have both first and last markers
    expect(screen.getByText('first')).toBeTruthy();
    expect(screen.getByText('last')).toBeTruthy();
  });
});
