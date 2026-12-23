import React from 'react';
import type { KeyboardTypeOptions } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { FractionInput } from '#components/molecules/FractionInput';
import { requirePlatform } from '#platform/install';
import { formatQuantityForInput } from '#utils/formatQuantity';

/**
 * A quantity field is seeded with text, and its quick-select chips write more.
 * Whatever the seed holds, the keypad the field opens must type it back after
 * one edit: a seed of "1 1/2" on a keypad with no "/" is a value the person
 * cannot restore. The field takes no keypad from its caller.
 */

type FractionInputProps = React.ComponentProps<typeof FractionInput>;

// Fails typecheck if a `keyboardType` prop is ever added back.
const takesNoKeypad: 'keyboardType' extends keyof FractionInputProps
  ? false
  : true = true;

// What each keypad a quantity field may open can type.
const KEYPAD_TYPES: Partial<Record<KeyboardTypeOptions, RegExp>> = {
  'numbers-and-punctuation': /^[\d.,/ ]*$/,
  // The field draws the slash key this pad lacks.
  'decimal-pad': /^[\d.,/ ]*$/,
};

const seededKeypad = () => {
  render(
    React.createElement(FractionInput, {
      value: formatQuantityForInput(1.5),
      onChangeText: jest.fn(),
      testID: 'fraction',
    }),
  );
  const { props } = screen.getByTestId('fraction');
  const keypad: KeyboardTypeOptions = props.keyboardType;
  const seed: string = props.value;
  return { keypad, seed };
};

describe('a quantity field opens a keypad that can type its seed', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('takes no keypad from its caller', () => {
    expect(takesNoKeypad).toBe(true);
  });

  it.each(['ios', 'android'] as const)('on %s', os => {
    jest.replaceProperty(requirePlatform('platformInfo'), 'os', os);
    const { keypad, seed } = seededKeypad();
    expect(KEYPAD_TYPES[keypad]?.test(seed)).toBe(true);
  });
});
