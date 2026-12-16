/**
 * The app's shell: the splash until the core is ready, then the navigation
 * inside the app's providers, over the client the app started with. The
 * screens behind the navigator and the native services are its boundary;
 * Detox drives the rest.
 */

// What the navigator renders stands in for every screen behind it, reading
// the form renderers the shell supplies.
jest.mock('../src/navigation/RootNavigator', () => {
  const { Text } = jest.requireActual('react-native');
  const { useFieldRenderers } = jest.requireActual(
    '../src/components/molecules/fieldRenderers',
  );
  return {
    Navigation: () => (
      <Text testID="navigation">
        {Object.keys(useFieldRenderers()).sort().join(',')}
      </Text>
    ),
  };
});

// Native SDKs: the app's boundary.
jest.mock('../src/services/performance/MemoryMonitor', () => ({
  MemoryMonitor: { start: jest.fn(), stop: jest.fn() },
}));
jest.mock('../src/services/performance/NativePerformanceService', () => ({
  NativePerformanceService: {
    initialize: jest.fn(),
    cleanup: jest.fn(),
    noteInteractiveGate: jest.fn(),
  },
}));
jest.mock('react-native-screens', () => ({
  enableScreens: jest.fn(),
  enableFreeze: jest.fn(),
}));

import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { MyFeatureFlagsDocument } from '#operations/user/featureFlags.generated';
import { useStore } from '../src/store';
import { kitTestIDs } from '../src/components/testIDs';
import { catalogFieldRenderers } from '../src/features/catalog/ui/catalogFieldRenderers';
import App from '../App';

/** The core is ready: device storage has hydrated. */
const ready = () => {
  act(() => {
    useStore.setState({ isHydrated: true });
  });
};

beforeEach(() => {
  useStore.setState({ isHydrated: false });
});

describe('the app', () => {
  it('shows the splash until the core is ready', () => {
    renderOnDevice(<App />, { realLinks: true, ownNavigation: true });

    expect(screen.getByTestId(kitTestIDs.splashScreen)).toBeTruthy();
    expect(screen.queryByTestId('navigation')).not.toBeOnTheScreen();
  });

  it('opens the navigation once ready, with the named form fields supplied', () => {
    renderOnDevice(<App />, { realLinks: true, ownNavigation: true });

    ready();

    expect(screen.queryByTestId(kitTestIDs.splashScreen)).not.toBeOnTheScreen();
    expect(screen.getByTestId('navigation')).toHaveTextContent(
      Object.keys(catalogFieldRenderers).sort().join(','),
    );
  });

  it('reads over the client the app started with', async () => {
    const server = new EdgeServer();
    renderOnDevice(<App />, {
      seed: [anAccount()],
      link: server.link,
      realLinks: true,
      ownNavigation: true,
    });

    ready();
    await server.receives(MyFeatureFlagsDocument);

    expect(server.requestsFor(MyFeatureFlagsDocument)).toHaveLength(1);
  });
});
