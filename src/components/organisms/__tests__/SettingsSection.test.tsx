import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { kitTestIDs } from '#components/testIDs';
import type { SettingItem } from '../SettingRow';
import { SettingsSection } from '../SettingsSection';

const ROUNDED_TOP = {
  borderTopLeftRadius: lightTheme.radii.lg,
  borderTopRightRadius: lightTheme.radii.lg,
};
const ROUNDED_BOTTOM = {
  borderBottomLeftRadius: lightTheme.radii.lg,
  borderBottomRightRadius: lightTheme.radii.lg,
};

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
    expect(screen.getByRole('button', { name: 'Log Out' })).toHaveStyle({
      ...ROUNDED_TOP,
      ...ROUNDED_BOTTOM,
    });
    expect(screen.queryByRole('header')).toBeNull();
    expect(screen.getAllByText(/./)).toEqual([screen.getByText('Log Out')]);
  });

  it('renders section title', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);
    expect(screen.getByText('Preferences')).toBeOnTheScreen();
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

    const card = screen.getByTestId(kitTestIDs.settingsCard);
    expect(card).toHaveStyle({ borderRadius: lightTheme.radii.lg });
    expect(card).not.toHaveStyle({ marginHorizontal: expect.anything() });
  });

  // Each row rules its bottom edge; the card's edge is not a rule.
  it('clips the rule under its last row', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);

    expect(screen.getByTestId(kitTestIDs.settingsCard)).toHaveStyle({
      overflow: 'hidden',
    });
    expect(screen.getByTestId(kitTestIDs.settingsCardRows)).toHaveStyle({
      marginBottom: -lightTheme.borderWidth.hairline,
    });
  });

  it('renders all setting items', () => {
    render(<SettingsSection title="Preferences" items={defaultItems} />);
    expect(screen.getByText('Theme')).toBeOnTheScreen();
    expect(screen.getByText('Language')).toBeOnTheScreen();
    expect(screen.getByText('Notifications')).toBeOnTheScreen();
  });

  it('rounds the top of its first row and the bottom of its last', () => {
    render(<SettingsSection title="Settings" items={defaultItems} />);
    const first = screen.getByRole('button', { name: 'Theme' });
    const middle = screen.getByRole('button', { name: 'Language' });
    const last = screen.getByRole('switch', { name: 'Notifications' });

    expect(first).toHaveStyle(ROUNDED_TOP);
    expect(first).not.toHaveStyle(ROUNDED_BOTTOM);
    expect(middle).not.toHaveStyle(ROUNDED_TOP);
    expect(middle).not.toHaveStyle(ROUNDED_BOTTOM);
    expect(last).not.toHaveStyle(ROUNDED_TOP);
    expect(last).toHaveStyle(ROUNDED_BOTTOM);
  });

  it('renders a single item as both first and last', () => {
    const singleItem: SettingItem[] = [
      { key: 'about', label: 'About', type: 'navigation', onPress: jest.fn() },
    ];
    render(<SettingsSection title="Info" items={singleItem} />);

    expect(screen.getByRole('button', { name: 'About' })).toHaveStyle({
      ...ROUNDED_TOP,
      ...ROUNDED_BOTTOM,
    });
  });
});
