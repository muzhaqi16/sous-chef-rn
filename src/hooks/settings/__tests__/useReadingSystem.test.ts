import { renderHook } from '@testing-library/react-native';
import { seedAccount } from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { UnitSystem } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useReadingSystem } from '../useReadingSystem';

const USER = {
  id: 'user-1',
  email: 'cook@example.com',
  emailVerified: true,
  onBoarded: true,
};

beforeEach(() => {
  openReplicaForSeeds();
  useStore.setState({ user: USER });
});

afterEach(() => {
  dropReplicaForSeeds();
});

describe('useReadingSystem', () => {
  it.each([
    [
      'an explicit metric on an imperial device',
      UnitSystem.Metric,
      UnitSystem.Imperial,
      UnitSystem.Metric,
    ],
    [
      'an explicit imperial on a metric device',
      UnitSystem.Imperial,
      UnitSystem.Metric,
      UnitSystem.Imperial,
    ],
    [
      '"Device default" on an en-US device',
      UnitSystem.System,
      UnitSystem.Imperial,
      UnitSystem.Imperial,
    ],
    [
      '"Device default" on a de-DE device',
      UnitSystem.System,
      UnitSystem.Metric,
      UnitSystem.Metric,
    ],
  ])('reads %s', (_label, preferred, device, expected) => {
    seedAccount({
      id: USER.id,
      settings: { preferredUnitSystem: preferred, deviceUnitSystem: device },
    });
    const { result } = renderHook(() => useReadingSystem());
    expect(result.current).toBe(expected);
  });
});
