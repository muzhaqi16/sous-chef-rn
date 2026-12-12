import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import { SplashScreen } from '../src/screens/SplashScreen';

describe('SplashScreen', () => {
  it('renders without crashing', () => {
    render(<SplashScreen />);
    expect(screen.getByTestId('splash-screen')).toBeTruthy();
  });

  it('shows the brand and tells a screen reader to wait', () => {
    render(<SplashScreen />);
    expect(screen.getByText('Sous Chef')).toBeOnTheScreen();
    expect(screen.getByText(t('loader.brandTagline'))).toBeOnTheScreen();
    expect(
      screen.getByRole('text', { name: t('labels.pleaseWait') }),
    ).toBeOnTheScreen();
  });
});
