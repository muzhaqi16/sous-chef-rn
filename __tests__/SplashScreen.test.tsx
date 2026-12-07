import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { SplashScreen } from '../src/screens/SplashScreen';

describe('SplashScreen', () => {
  it('renders without crashing', () => {
    render(<SplashScreen />);
    expect(screen.getByTestId('splash-screen')).toBeTruthy();
  });

  it('is defined', () => {
    expect(SplashScreen).toBeDefined();
  });
});
