import { anAccount } from '#/test-utils/builders/account';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { useReadingSystem } from '../useReadingSystem';

describe('useReadingSystem', () => {
  it.each([
    [
      'an explicit metric on an imperial device',
      'METRIC',
      'IMPERIAL',
      'METRIC',
    ],
    [
      'an explicit imperial on a metric device',
      'IMPERIAL',
      'METRIC',
      'IMPERIAL',
    ],
    ['"Device default" on an en-US device', 'SYSTEM', 'IMPERIAL', 'IMPERIAL'],
    ['"Device default" on a de-DE device', 'SYSTEM', 'METRIC', 'METRIC'],
  ] as const)('reads %s', (_label, preferred, device, expected) => {
    const { result } = renderHookOnDevice(() => useReadingSystem(), {
      seed: [
        anAccount({
          id: 'user-1',
          readsIn: device,
          settings: { preferredUnitSystem: preferred },
        }),
      ],
    });

    expect(result.current).toBe(expected);
  });
});
