import React from 'react';
import { Text } from '#components/atoms/Text';
import { act, render, screen } from '@testing-library/react-native';
import { laysOut } from '#/test-utils/builders/layout';
import { motion } from '#theme/motion';
import { Reveal } from '../Reveal';

describe('Reveal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows content open from the first render, and none closed from it', () => {
    render(
      <>
        <Reveal open>
          <Text>Store</Text>
        </Reveal>
        <Reveal open={false}>
          <Text>Date</Text>
        </Reveal>
      </>,
    );

    expect(screen.getByText('Store')).toBeTruthy();
    expect(screen.queryByText('Date')).toBeNull();
  });

  it('opens again after a close, and keeps the content until the close has run', () => {
    laysOut();
    const reveal = (open: boolean) => (
      <Reveal open={open}>
        <Text>Date</Text>
      </Reveal>
    );
    const { rerender } = render(reveal(false));

    rerender(reveal(true));
    expect(screen.getByText('Date')).toBeVisible();
    rerender(reveal(false));
    // Still there while it shrinks away.
    expect(
      screen.getByText('Date', { includeHiddenElements: true }),
    ).toBeTruthy();

    act(() => {
      jest.advanceTimersByTime(motion.timing.STANDARD);
    });
    expect(screen.queryByText('Date')).toBeNull();

    rerender(reveal(true));
    expect(screen.getByText('Date')).toBeVisible();

    // Opened in the same update the close ends in.
    rerender(reveal(false));
    act(() => {
      jest.advanceTimersByTime(motion.timing.STANDARD);
      rerender(reveal(true));
    });
    expect(screen.getByText('Date')).toBeVisible();
  });

  it('tells how it stands once it has slid open or shut', () => {
    const onRest = jest.fn();
    const reveal = (open: boolean) => (
      <Reveal open={open} onRest={onRest}>
        <Text>Date</Text>
      </Reveal>
    );
    const { rerender } = render(reveal(true));
    act(() => {
      jest.advanceTimersByTime(motion.timing.STANDARD);
    });
    expect(onRest).toHaveBeenLastCalledWith(true);

    rerender(reveal(false));
    expect(onRest).toHaveBeenCalledTimes(1);
    act(() => {
      jest.advanceTimersByTime(motion.timing.STANDARD);
    });
    expect(onRest).toHaveBeenLastCalledWith(false);
  });
});
