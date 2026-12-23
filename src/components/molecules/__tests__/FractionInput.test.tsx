'use no memo';
import React from 'react';
import { Platform } from 'react-native';
import { Text } from '#components/atoms/Text';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { FractionInput } from '../FractionInput';
import { requirePlatform } from '#platform/install';

describe('FractionInput', () => {
  const defaultProps = {
    value: '',
    onChangeText: jest.fn(),
    testID: 'fraction-input',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders without crashing', () => {
    render(<FractionInput {...defaultProps} />);
    expect(screen.getByTestId('fraction-input')).toBeTruthy();
  });

  it('is named by the label it shows, with required and its error', () => {
    const { rerender } = render(
      <FractionInput {...defaultProps} label="Amount" />,
    );
    expect(screen.getByText('Amount')).toBeTruthy();
    expect(screen.getByTestId('fraction-input')).toHaveProp(
      'accessibilityLabel',
      'Amount',
    );

    rerender(
      <FractionInput
        {...defaultProps}
        label="Amount"
        required
        error="Enter an amount"
      />,
    );
    const input = screen.getByTestId('fraction-input');
    const spoken = 'Amount, required, Error: Enter an amount';
    expect(input).toHaveProp('accessibilityLabel', spoken);
    expect(screen.getByText(/^Amount/)).toHaveProp(
      'nativeID',
      input.props.accessibilityLabelledBy,
    );
  });

  // TalkBack names a field through its label; VoiceOver reads both views.
  it.each([
    ['android', 'Amount, required, Error: Enter an amount'],
    ['ios', undefined],
  ] as const)(
    'has its label speak for it only on Android: %s',
    (os, spoken) => {
      const platform = jest.replaceProperty(Platform, 'OS', os);
      render(
        <FractionInput
          {...defaultProps}
          label="Amount"
          required
          error="Enter an amount"
        />,
      );

      expect(screen.getByText(/^Amount/).props.accessibilityLabel).toBe(spoken);
      platform.restore();
    },
  );

  it('displays placeholder text', () => {
    render(<FractionInput {...defaultProps} placeholder="e.g., 1/2" />);
    expect(screen.getByPlaceholderText('e.g., 1/2')).toBeTruthy();
  });

  it('shows error message when error prop is provided', () => {
    render(<FractionInput {...defaultProps} error="Invalid fraction" />);
    expect(screen.getByText('Invalid fraction')).toBeTruthy();
  });

  it('shows a localized format error for an invalid value', () => {
    render(<FractionInput {...defaultProps} value="abc" />);
    expect(screen.getByText('Formats: 1/4, 1 1/4, 0.75, or 2')).toBeTruthy();
  });

  it.each(['1,5', '1.5', '1 1/4', '3/4', '2'])(
    'accepts %s without a format error',
    value => {
      // A comma-locale keypad offers no `.` at all, and
      // `parseFractionalInput` already handles both separators — the field
      // must not reject what the parser accepts.
      render(<FractionInput {...defaultProps} value={value} />);
      expect(screen.queryByText('Formats: 1/4, 1 1/4, 0.75, or 2')).toBeNull();
    },
  );

  it('calls onChangeText when text is entered', () => {
    render(<FractionInput {...defaultProps} />);
    const input = screen.getByTestId('fraction-input');
    fireEvent.changeText(input, '1/2');
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('1/2');
  });

  it.each(['', '1', '12.', '1,2', '1 ', '1 1', '1 1/', '1 1/4', '3/', '3/4'])(
    'takes %p, a quantity part-typed',
    text => {
      render(<FractionInput {...defaultProps} value="1" />);
      fireEvent.changeText(screen.getByTestId('fraction-input'), text);
      expect(defaultProps.onChangeText).toHaveBeenCalledWith(text);
    },
  );

  // A hardware key or a paste reaches the field whatever its keypad offers.
  it.each(['a', '1a', '1.2.3', '1//2', '-1', '1 1/2/', '1/2 3'])(
    'drops %p, which no quantity starts with',
    text => {
      render(<FractionInput {...defaultProps} value="1" />);
      fireEvent.changeText(screen.getByTestId('fraction-input'), text);
      expect(defaultProps.onChangeText).not.toHaveBeenCalled();
    },
  );

  it('opens the keypad with a slash and offers fractions on iOS', () => {
    render(<FractionInput {...defaultProps} />);
    expect(screen.getByTestId('fraction-input').props.keyboardType).toBe(
      'numbers-and-punctuation',
    );
    expect(screen.getByPlaceholderText('e.g., 1, 1 1/4, or 1.5')).toBeTruthy();
  });

  describe('on Android, which has no keypad with a slash', () => {
    beforeEach(() => {
      jest.replaceProperty(requirePlatform('platformInfo'), 'os', 'android');
    });
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('opens the decimal pad and offers decimals', () => {
      render(<FractionInput {...defaultProps} />);
      expect(screen.getByTestId('fraction-input').props.keyboardType).toBe(
        'decimal-pad',
      );
      expect(screen.getByPlaceholderText('e.g., 1 or 1.5')).toBeTruthy();
    });

    it('names only decimals in its format error', () => {
      render(<FractionInput {...defaultProps} value="1.2.3" />);
      expect(screen.getByText('Formats: 0.75 or 2')).toBeTruthy();
    });

    it('still accepts a fraction a paste brings', () => {
      render(<FractionInput {...defaultProps} value="1" />);
      fireEvent.changeText(screen.getByTestId('fraction-input'), '1 1/4');
      expect(defaultProps.onChangeText).toHaveBeenCalledWith('1 1/4');
    });
  });

  it('draws its accessory beside the input', () => {
    render(
      <FractionInput
        {...defaultProps}
        accessory={<Text testID="beside">All</Text>}
      />,
    );
    expect(screen.getByTestId('beside')).toBeTruthy();
  });
});
