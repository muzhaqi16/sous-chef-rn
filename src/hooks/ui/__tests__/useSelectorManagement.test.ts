import { renderHook, act } from '@testing-library/react-native';
import { useSelectorManagement } from '../useSelectorManagement';

const setOverlayOpen = jest.fn();

beforeEach(() => {
  setOverlayOpen.mockReset();
});

function renderSelector() {
  return renderHook(() => useSelectorManagement({ setOverlayOpen }));
}

describe('useSelectorManagement', () => {
  it('shows the selector and claims the overlay when opened', () => {
    const { result } = renderSelector();
    expect(result.current.selectorVisible).toBe(false);

    act(() => {
      result.current.handleOpenSelector();
    });

    expect(result.current.selectorVisible).toBe(true);
    expect(setOverlayOpen).toHaveBeenLastCalledWith(true);
  });

  it('takes the selector away, and frees the overlay once it reports gone', () => {
    const { result } = renderSelector();
    act(() => {
      result.current.handleOpenSelector();
    });

    act(() => {
      result.current.closeSelector();
    });
    expect(result.current.selectorVisible).toBe(false);
    expect(setOverlayOpen).toHaveBeenLastCalledWith(true);

    act(() => {
      result.current.handleOverlayClose();
    });
    expect(setOverlayOpen).toHaveBeenLastCalledWith(false);
  });

  it('hides a selector dismissed by a swipe or the backdrop, so it opens again', () => {
    const { result } = renderSelector();
    act(() => {
      result.current.handleOpenSelector();
    });

    act(() => {
      result.current.handleOverlayClose();
    });
    expect(result.current.selectorVisible).toBe(false);

    act(() => {
      result.current.handleOpenSelector();
    });
    expect(result.current.selectorVisible).toBe(true);
  });

  it('claims the overlay when the selector reports it opened', () => {
    const { result } = renderSelector();

    act(() => {
      result.current.handleOverlayOpen();
    });

    expect(setOverlayOpen).toHaveBeenLastCalledWith(true);
  });
});
