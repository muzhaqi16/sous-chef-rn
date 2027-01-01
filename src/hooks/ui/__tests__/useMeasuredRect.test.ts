import { renderHook } from '@testing-library/react-native';
import type { ViewInstance } from 'react-native';
import { domRect } from '#/test-utils/builders/layout';
import { windowIs } from '#/test-utils/deviceWindow';
import { useMeasuredRect } from '../useMeasuredRect';

// A view at window (10, 30) measuring width x height.
const viewMeasuring = (width: number, height: number) =>
  ({
    getBoundingClientRect: () => domRect({ x: 10, y: 30, width, height }),
  } as unknown as ViewInstance);

beforeEach(() => {
  jest.spyOn(global, 'requestAnimationFrame').mockImplementation(callback => {
    callback(0);
    return 0;
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useMeasuredRect', () => {
  it('reports the view’s page rect', () => {
    const onMeasure = jest.fn();
    const { result } = renderHook(() => useMeasuredRect(onMeasure));
    result.current.ref.current = viewMeasuring(40, 20);

    result.current.measure();

    expect(onMeasure).toHaveBeenCalledWith({
      x: 10,
      y: 30,
      width: 40,
      height: 20,
    });
  });

  // A spotlight cut to a zero-size hole points at nothing.
  it('reports nothing for a view not laid out yet', () => {
    const onMeasure = jest.fn();
    const { result } = renderHook(() => useMeasuredRect(onMeasure));
    result.current.ref.current = viewMeasuring(0, 20);

    result.current.measure();

    expect(onMeasure).not.toHaveBeenCalled();
  });

  // A tour step's target: the receiver is passed only once the step starts,
  // after the view's last layout, so no `onLayout` measures it.
  it('measures when a receiver arrives after mount', () => {
    const onMeasure = jest.fn();
    const { result, rerender } = renderHook(
      ({ receiver }: { receiver?: typeof onMeasure }) =>
        useMeasuredRect(receiver),
      { initialProps: {} },
    );
    result.current.ref.current = viewMeasuring(40, 20);

    rerender({ receiver: onMeasure });

    expect(onMeasure).toHaveBeenCalledWith({
      x: 10,
      y: 30,
      width: 40,
      height: 20,
    });
  });

  // The move-to-pantry step switches the list to Purchased as it starts: the
  // row slides in with the pager, which moves it without a layout.
  it('reports an arriving view once it stops moving', () => {
    const onMeasure = jest.fn();
    const { result, rerender } = renderHook(
      ({ receiver }: { receiver?: typeof onMeasure }) =>
        useMeasuredRect(receiver),
      { initialProps: {} },
    );
    const positions = [300, 160, 40, 10, 10];
    result.current.ref.current = {
      getBoundingClientRect: () =>
        domRect({ x: positions.shift() ?? 10, y: 30, width: 40, height: 20 }),
    } as unknown as ViewInstance;

    rerender({ receiver: onMeasure });

    expect(onMeasure).toHaveBeenCalledTimes(1);
    expect(onMeasure).toHaveBeenCalledWith({
      x: 10,
      y: 30,
      width: 40,
      height: 20,
    });
  });

  // A page centred in the window moves with it, laid out at the same size.
  it('measures again as the window is resized', () => {
    const onMeasure = jest.fn();
    const { result } = renderHook(() => useMeasuredRect(onMeasure));
    result.current.ref.current = viewMeasuring(40, 20);

    windowIs({ width: 1180, height: 820 });

    expect(onMeasure).toHaveBeenCalledWith({
      x: 10,
      y: 30,
      width: 40,
      height: 20,
    });
  });

  it('leaves a receiver present from mount to its layout', () => {
    const getBoundingClientRect = jest.fn();
    const { result, rerender } = renderHook(() => useMeasuredRect(jest.fn()));
    result.current.ref.current = {
      getBoundingClientRect,
    } as unknown as ViewInstance;

    rerender({});

    expect(getBoundingClientRect).not.toHaveBeenCalled();
  });

  it('measures nothing without a receiver', () => {
    const getBoundingClientRect = jest.fn();
    const { result } = renderHook(() => useMeasuredRect(undefined));
    result.current.ref.current = {
      getBoundingClientRect,
    } as unknown as ViewInstance;

    result.current.measure();

    expect(getBoundingClientRect).not.toHaveBeenCalled();
  });
});
