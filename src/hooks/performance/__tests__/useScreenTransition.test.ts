'use no memo';

jest.mock('#services/performance/types', () => ({
  DEFAULT_PERFORMANCE_CONFIG: {
    enabled: true,
    trackRenders: true,
    trackMemory: false,
    trackScreens: true,
    sampleRate: 1.0,
    flashListInstrumentationSampleRate: 1.0,
    memoryWarningThreshold: 80,
    maxMemorySnapshots: 100,
  },
}));

const mockRecordScreenTransition = jest.fn();
jest.mock('#store/performanceStore', () => ({
  usePerformanceStore: {
    getState: jest.fn(() => ({
      recordScreenTransition: mockRecordScreenTransition,
    })),
  },
}));

import { CommonActions } from '@react-navigation/native';
import { act } from '@testing-library/react-native';
import {
  renderHookOnDevice,
  standIn,
} from '#/test-utils/builders/renderOnDevice';
import { navigationRef } from '#services/NavigationService';
import { useScreenTransition } from '../useScreenTransition';
import performance from 'react-native-performance';
import { Telemetry } from '#services/telemetry';

describe('useScreenTransition', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('creates a focus mark when enabled', () => {
    renderHookOnDevice(() => useScreenTransition('HomeScreen'));

    expect(performance.mark).toHaveBeenCalledWith('screen:HomeScreen:focus');
  });

  it('does not create marks when enabled is false', () => {
    renderHookOnDevice(() =>
      useScreenTransition('HomeScreen', { enabled: false }),
    );

    expect(performance.mark).not.toHaveBeenCalled();
  });

  it('never marks a mount — the measure it fed was removed', () => {
    renderHookOnDevice(() => useScreenTransition('HomeScreen'));

    // Focus mark is still created
    expect(performance.mark).toHaveBeenCalledWith('screen:HomeScreen:focus');
    // The mount mark is gone: it sat in the same commit as the focus mark, so
    // the measure between them read ~0 on every screen.
    expect(performance.mark).not.toHaveBeenCalledWith(
      'screen:HomeScreen:mounted',
    );
  });

  it('clears its marks when the screen loses focus', () => {
    renderHookOnDevice(() => useScreenTransition('HomeScreen'), {
      screens: { Profile: standIn },
    });
    expect(performance.clearMarks).not.toHaveBeenCalled();

    act(() => {
      navigationRef.dispatch(CommonActions.navigate('Profile'));
    });

    expect(performance.clearMarks).toHaveBeenCalledWith(
      'screen:HomeScreen:focus',
    );
    expect(performance.clearMarks).toHaveBeenCalledWith(
      'screen:HomeScreen:interactiveEnd',
    );
  });

  it('reports a slow transition without putting duration in a label', () => {
    // duration as a label mints a new time series per distinct millisecond.
    jest.useFakeTimers();
    (performance.measure as jest.Mock).mockReturnValue({ duration: 600 });

    try {
      renderHookOnDevice(() => useScreenTransition('SlowScreen'));
      jest.runAllTimers();

      const call = (Telemetry.increment as jest.Mock).mock.calls.find(
        c => c[0] === 'slow_screen_transitions_total',
      );
      expect(call).toBeDefined();
      expect(call![2]).toEqual({ screen: 'SlowScreen' });
      expect(mockRecordScreenTransition).toHaveBeenCalledWith(
        'SlowScreen',
        600,
      );
    } finally {
      jest.useRealTimers();
      (performance.measure as jest.Mock).mockReset();
    }
  });

  it('handles different screen names', () => {
    renderHookOnDevice(() => useScreenTransition('SettingsScreen'));

    expect(performance.mark).toHaveBeenCalledWith(
      'screen:SettingsScreen:focus',
    );
  });
});
