import { act, renderHook } from '@testing-library/react-native';
import { useActiveSheet } from '../useActiveSheet';

type Sheet = { type: 'save' } | { type: 'report'; target: string };

describe('useActiveSheet', () => {
  it('keeps a sheet open when the sheet it replaced dismisses late, and closes it on its own dismiss', () => {
    const { result } = renderHook(() => useActiveSheet<Sheet>());

    act(() => {
      result.current.open({ type: 'save' });
    });
    act(() => {
      result.current.open({ type: 'report', target: 'recipe-1' });
    });
    act(() => {
      result.current.close('save');
    });
    expect(result.current.active).toEqual({
      type: 'report',
      target: 'recipe-1',
    });

    act(() => {
      result.current.close('report');
    });
    expect(result.current.active).toBeNull();
  });
});
