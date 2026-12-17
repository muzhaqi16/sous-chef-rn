'use no memo';
import React from 'react';
import { Platform } from 'react-native';
import { screen } from '@testing-library/react-native';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
// Environment is auto-mocked via jest.setup.js + src/utils/__mocks__/environment.ts.
// We override specific return values per-test below.
import { Environment } from '#utils/environment';
import { DebugInfo } from '../DebugInfo';

beforeAll(() => {
  Object.defineProperty(Platform, 'Version', {
    get: () => '17.0',
    configurable: true,
  });
});

describe('DebugInfo', () => {
  beforeEach(() => {
    (Environment.shouldEnableDebugFeatures as jest.Mock).mockReturnValue(true);
    (Environment.getConfig as jest.Mock).mockReturnValue({
      buildMode: 'development',
      isDevelopment: true,
      isStaging: false,
      isProduction: false,
      isTesting: true,
    });
    (Environment.getApiConfig as jest.Mock).mockReturnValue({
      baseUrl: 'http://localhost:4000',
      wsUrl: 'ws://localhost:4000',
      timeout: 30000,
      retries: 3,
    });
  });

  it('shows environment section', () => {
    renderOnDevice(<DebugInfo />);
    expect(screen.getByText('Environment')).toBeVisible();
  });

  it('shows Copy All Info button', () => {
    renderOnDevice(<DebugInfo />);
    expect(screen.getByText('Copy All Info')).toBeVisible();
  });

  it('shows not available message when debug features disabled', () => {
    (Environment.shouldEnableDebugFeatures as jest.Mock).mockReturnValue(false);
    renderOnDevice(<DebugInfo />);
    expect(screen.getByText(/only available in development/)).toBeVisible();
  });
});
