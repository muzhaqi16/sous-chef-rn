'use no memo';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { QuantityTextInput } from '../QuantityTextInput';
import { requirePlatform } from '#platform/install';

describe('QuantityTextInput', () => {
  const defaultProps = {
    value: '',
    onChangeText: jest.fn(),
    testID: 'quantity',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each(['', '1', '12.', '1,2', '1 ', '1 1', '1 1/', '1 1/4', '3/', '3/4'])(
    'takes %p, a quantity part-typed',
    text => {
      render(<QuantityTextInput {...defaultProps} value="1" />);
      fireEvent.changeText(screen.getByTestId('quantity'), text);
      expect(defaultProps.onChangeText).toHaveBeenCalledWith(text);
    },
  );

  // A hardware key or a paste reaches the field whatever its keypad offers.
  it.each(['a', '1a', '1.2.3', '1//2', '-1', '1 1/2/', '1/2 3'])(
    'drops %p, which no quantity starts with',
    text => {
      render(<QuantityTextInput {...defaultProps} value="1" />);
      fireEvent.changeText(screen.getByTestId('quantity'), text);
      expect(defaultProps.onChangeText).not.toHaveBeenCalled();
    },
  );

  it('opens the keypad with a slash on iOS, and draws no key for one', () => {
    render(<QuantityTextInput {...defaultProps} value="1" />);
    const field = screen.getByTestId('quantity');
    fireEvent(field, 'focus');

    expect(field.props.keyboardType).toBe('numbers-and-punctuation');
    expect(screen.queryByRole('button', { name: 'Fraction slash' })).toBeNull();
  });

  describe('on Android, which has no number pad with a slash', () => {
    beforeEach(() => {
      jest.replaceProperty(requirePlatform('platformInfo'), 'os', 'android');
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    const renderFocused = (value: string) => {
      render(<QuantityTextInput {...defaultProps} value={value} />);
      fireEvent(screen.getByTestId('quantity'), 'focus');
    };
    const slashKey = () =>
      screen.getByRole('button', { name: 'Fraction slash' });

    it('opens the decimal pad, with a slash key only while the field is focused', () => {
      renderFocused('1');
      expect(screen.getByTestId('quantity').props.keyboardType).toBe(
        'decimal-pad',
      );
      expect(slashKey()).toBeTruthy();
      fireEvent(screen.getByTestId('quantity'), 'blur');
      expect(
        screen.queryByRole('button', { name: 'Fraction slash' }),
      ).toBeNull();
    });

    it.each([
      ['1', '1/'],
      ['1 1', '1 1/'],
    ])('adds the slash to %p', (value, typed) => {
      renderFocused(value);
      fireEvent.press(slashKey());
      expect(defaultProps.onChangeText).toHaveBeenCalledWith(typed);
      // Past the slash, over no selection: the next digit follows it.
      expect(screen.getByTestId('quantity')).toHaveProp('selection', {
        start: typed.length,
        end: typed.length,
      });
    });

    it.each(['', '1.5', '1/', '1/4'])(
      'disables the key at %p, which takes no slash',
      value => {
        renderFocused(value);
        expect(slashKey()).toBeDisabled();
      },
    );
  });
});
