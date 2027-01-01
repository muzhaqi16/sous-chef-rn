import { renderHook } from '@testing-library/react-native';
import { windowIs } from '#/test-utils/deviceWindow';
import { usePageColumn } from '../usePageColumn';

describe('usePageColumn', () => {
  // What a sheet, a toast and a photo are placed by.
  it('fills an upright phone, and is centred at a readable width on a tablet', () => {
    const { result } = renderHook(usePageColumn);
    expect(result.current).toEqual({ width: 390, left: 0, right: 0 });

    windowIs({ width: 834, height: 1194 });

    expect(result.current).toEqual({ width: 640, left: 97, right: 97 });
  });
});
