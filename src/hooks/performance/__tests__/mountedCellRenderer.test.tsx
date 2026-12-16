import React, { type ComponentRef, createRef } from 'react';
import { render, screen } from '@testing-library/react-native';
import { View } from 'react-native';
import { RowReflowContext } from '#hooks/animations/useRowReflow';
import {
  createMountedCellRenderer,
  MountedCellRegistry,
  PlainAnimatedCellRenderer,
} from '../mountedCellRenderer';

describe('createMountedCellRenderer', () => {
  it('registers a cell on commit, re-keys it when FlashList recycles it to another index, and removes it on unmount', () => {
    const registry = new MountedCellRegistry();
    const Cell = createMountedCellRenderer(registry);

    render(<Cell index={3} />);
    expect(registry.values()).toEqual([3]);

    screen.rerender(<Cell index={7} />);
    expect(registry.values()).toEqual([7]);

    screen.unmount();
    expect(registry.size).toBe(0);

    // The unmount scheduled a flush; drop it so no frame fires after the test.
    registry.dispose();
  });

  // The registry's CONTENTS are updated synchronously on commit — that is what
  // the assertions above check. The listener is not: it is a whole
  // visible-range computation, and calling it once per registration made a
  // commit's instrumentation cost quadratic in the cells it touched.
  it('coalesces the listener to one call per frame however many cells changed', () => {
    jest.useFakeTimers();
    try {
      const registry = new MountedCellRegistry();
      const onChange = jest.fn();
      registry.setOnChange(onChange);
      const Cell = createMountedCellRenderer(registry);

      render(
        <>
          {Array.from({ length: 12 }, (_, i) => (
            <Cell key={i} index={i} />
          ))}
        </>,
      );

      // Twelve registrations, no evaluation yet.
      expect(registry.size).toBe(12);
      expect(onChange).not.toHaveBeenCalled();

      jest.runOnlyPendingTimers();
      expect(onChange).toHaveBeenCalledTimes(1);

      screen.unmount();
      registry.dispose();
    } finally {
      jest.useRealTimers();
    }
  });

  it('drops a pending evaluation when the list goes away', () => {
    jest.useFakeTimers();
    try {
      const registry = new MountedCellRegistry();
      const onChange = jest.fn();
      registry.setOnChange(onChange);
      const Cell = createMountedCellRenderer(registry);

      render(<Cell index={0} />);
      registry.dispose();

      jest.runOnlyPendingTimers();
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps one entry per cell instance, so two cells at one index count as one rendered row', () => {
    const registry = new MountedCellRegistry();
    const Cell = createMountedCellRenderer(registry);

    render(
      <>
        <Cell index={2} />
        <Cell index={2} />
      </>,
    );

    expect(registry.size).toBe(2);
    expect(registry.countMountedInRange(0, 5)).toBe(1);
  });

  it('ignores a cell rendered without an index', () => {
    const registry = new MountedCellRegistry();
    const onChange = jest.fn();
    registry.setOnChange(onChange);
    const Cell = createMountedCellRenderer(registry);

    render(<Cell />);

    expect(registry.size).toBe(0);
    registry.dispose();
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('MountedCellRegistry.countMountedInRange', () => {
  it('counts distinct indices inside the inclusive range', () => {
    const registry = new MountedCellRegistry();
    registry.set(1, 4);
    registry.set(2, 5);
    registry.set(3, 5);
    registry.set(4, 9);
    expect(registry.countMountedInRange(4, 8)).toBe(2);
    expect(registry.countMountedInRange(5, 5)).toBe(1);
    expect(registry.countMountedInRange(0, 3)).toBe(0);
    expect(new MountedCellRegistry().countMountedInRange(0, 10)).toBe(0);
  });
});

describe('the unsampled cell renderer', () => {
  it('still wraps the cell in an Animated.View', () => {
    // The wrapper is not instrumentation: FlashList's Reanimated guide requires
    // a cell renderer that renders one, or layout animations on cells stop
    // working. Handing FlashList `undefined` in an unsampled session costs ~95%
    // of release sessions every cell layout animation.
    render(
      <PlainAnimatedCellRenderer index={0} testID="cell">
        <View testID="row" />
      </PlainAnimatedCellRenderer>,
    );

    expect(screen.getByTestId('cell')).toBeTruthy();
    expect(screen.getByTestId('row')).toBeTruthy();
  });

  it('does not touch the registry', () => {
    // The measurement is the sampled half, and this renderer is the one that
    // does without it.
    const registry = new MountedCellRegistry();

    render(
      <PlainAnimatedCellRenderer index={3}>
        <View />
      </PlainAnimatedCellRenderer>,
    );

    expect(registry.countMountedInRange(0, 10)).toBe(0);
  });
});

const renderers = [
  {
    name: 'the sampled renderer',
    Cell: createMountedCellRenderer(new MountedCellRegistry()),
  },
  { name: 'the unsampled renderer', Cell: PlainAnimatedCellRenderer },
];

// FlashList measures each cell through the ref it hands the cell renderer.
it.each(renderers)(
  '$name hands the ref it is given to its view',
  ({ Cell }) => {
    const ref = createRef<ComponentRef<typeof View>>();
    render(<Cell ref={ref} index={0} testID="cell" />);

    expect(ref.current).not.toBeNull();
  },
);

describe('the cell reflow transition', () => {
  it.each(renderers)(
    '$name animates `top` only while its list reflows',
    ({ Cell }) => {
      const cellStyle = (reflowing: boolean | null) => {
        const cell = <Cell index={0} testID="cell" style={{ top: 40 }} />;
        render(
          reflowing === null ? (
            cell
          ) : (
            <RowReflowContext.Provider value={reflowing}>
              {cell}
            </RowReflowContext.Provider>
          ),
        );
        // The cell's own style, or it followed by the transition.
        return [screen.getByTestId('cell').props.style].flat();
      };
      const transition = expect.objectContaining({ transitionProperty: 'top' });

      expect(cellStyle(true)).toEqual([{ top: 40 }, transition]);
      expect(cellStyle(false)).not.toContainEqual(transition);
      // A list that never provides the flag never reflows.
      expect(cellStyle(null)).not.toContainEqual(transition);
    },
  );
});
