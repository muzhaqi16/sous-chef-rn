'use no memo';
import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { AmountInput } from '../AmountInput';
import { EMPTY_LEVEL } from '#domain/partLevels';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';

jest.mock('@react-native-vector-icons/ionicons', () => ({
  __esModule: true,
  default: 'Icon',
  Ionicons: 'Icon',
}));

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

describe('AmountInput', () => {
  const defaultProps = {
    value: '5',
    onChangeText: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
  });

  it('renders with the correct value', () => {
    render(<AmountInput {...defaultProps} />);
    expect(screen.getByDisplayValue('5')).toBeTruthy();
  });

  it('renders label when provided', () => {
    render(<AmountInput {...defaultProps} label="Quantity" />);
    expect(screen.getByText('Quantity')).toBeTruthy();
  });

  // One accessible element over the counter hides the field from VoiceOver.
  it('leaves the field and each step reachable on their own', () => {
    render(<AmountInput {...defaultProps} />);
    const field = screen.getByDisplayValue('5');
    const accessibleHosts: unknown[] = [];
    for (let node = field.parent; node; node = node.parent) {
      if (typeof node.type === 'string' && node.props.accessible) {
        accessibleHosts.push(node);
      }
    }

    expect(accessibleHosts).toEqual([]);
    expect(
      screen.getByRole('button', { name: 'Decrease quantity' }),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Increase quantity' }),
    ).toBeOnTheScreen();
  });

  it('calls onChangeText when increment is pressed', async () => {
    const user = userEvent.setup();
    render(<AmountInput {...defaultProps} />);
    const incrementBtn = screen.getByLabelText('Increase quantity');
    await user.press(incrementBtn);
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('6');
  });

  it('calls onChangeText when decrement is pressed', async () => {
    const user = userEvent.setup();
    render(<AmountInput {...defaultProps} />);
    const decrementBtn = screen.getByLabelText('Decrease quantity');
    await user.press(decrementBtn);
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('4');
  });

  it('does not go below min value on decrement', async () => {
    const user = userEvent.setup();
    render(<AmountInput {...defaultProps} value="0" min={0} />);
    const decrementBtn = screen.getByLabelText('Decrease quantity');
    await user.press(decrementBtn);
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('0');
  });

  // A row of its own says the rest: the label is only spoken.
  it('stands alone as a number a row can hold, never stepped below its least', async () => {
    const user = userEvent.setup();
    const onBlur = jest.fn();
    const props = {
      ...defaultProps,
      label: 'Packages of Milk',
      numberAlone: true,
      wholeOne: 1,
      min: 1,
      onBlur,
    };
    render(<AmountInput {...props} value="2" />);
    expect(screen.queryByText('Packages of Milk')).toBeNull();
    expect(screen.queryByRole('adjustable')).toBeNull();
    const field = screen.getByLabelText(/^Packages of Milk/);
    expect(field).toHaveDisplayValue('2');

    await user.press(screen.getByLabelText('Decrease quantity'));
    fireEvent(field, 'blur');
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('1');
    expect(onBlur).toHaveBeenCalledTimes(1);

    screen.rerender(<AmountInput {...props} value="1" />);
    expect(screen.getByLabelText('Decrease quantity')).toBeDisabled();
  });

  it('steps a blank field from none, and shows the least it takes', async () => {
    const user = userEvent.setup();
    render(<AmountInput {...defaultProps} value="" />);
    expect(screen.getByPlaceholderText('0')).toBeOnTheScreen();
    await user.press(screen.getByLabelText('Increase quantity'));
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('1');
  });

  it('leaves text that reads as no amount as it was typed', async () => {
    const user = userEvent.setup();
    render(<AmountInput {...defaultProps} value="1/0" />);
    await user.press(screen.getByLabelText('Increase quantity'));
    await user.press(screen.getByLabelText('Decrease quantity'));
    expect(defaultProps.onChangeText).not.toHaveBeenCalled();
  });

  it('does not call callbacks when disabled', async () => {
    const user = userEvent.setup();
    render(<AmountInput {...defaultProps} disabled />);
    const incrementBtn = screen.getByLabelText('Increase quantity');
    await user.press(incrementBtn);
    expect(defaultProps.onChangeText).not.toHaveBeenCalled();
  });

  describe('on a comma-decimal device', () => {
    beforeEach(() => {
      jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    });

    it('steps a comma-typed value and writes the comma back', async () => {
      const user = userEvent.setup();
      render(
        <AmountInput
          {...defaultProps}
          value="0,2"
          step={0.1}
          notation="decimal"
        />,
      );
      await user.press(screen.getByLabelText('Increase quantity'));
      expect(defaultProps.onChangeText).toHaveBeenCalledWith('0,3');
    });

    it('writes a cooking fraction where one equals the stepped value', async () => {
      const user = userEvent.setup();
      render(<AmountInput {...defaultProps} value="1,25" step={0.25} />);
      await user.press(screen.getByLabelText('Increase quantity'));
      expect(defaultProps.onChangeText).toHaveBeenCalledWith('1 1/2');
    });

    it('rounds a stepped value to three places', async () => {
      const user = userEvent.setup();
      render(<AmountInput {...defaultProps} value="0,1" step={0.2} />);
      await user.press(screen.getByLabelText('Increase quantity'));
      expect(defaultProps.onChangeText).toHaveBeenCalledWith('0,3');
    });
  });

  it('updates value on direct text input', () => {
    render(<AmountInput {...defaultProps} />);
    const input = screen.getByDisplayValue('5');
    fireEvent.changeText(input, '10');
    expect(defaultProps.onChangeText).toHaveBeenCalledWith('10');
  });

  it('drops a keystroke no quantity starts with', () => {
    render(<AmountInput {...defaultProps} />);
    fireEvent.changeText(screen.getByDisplayValue('5'), '5a');
    expect(defaultProps.onChangeText).not.toHaveBeenCalled();
  });

  it('says what the amount comes to, and sets it by the part of one', () => {
    const onLevel = jest.fn();
    render(
      <AmountInput
        {...defaultProps}
        says="Remaining: 3 jars"
        slider={{
          label: 'How much is left',
          level: 4,
          max: 6,
          of: 'package',
          onChange: onLevel,
          testID: 'part',
        }}
      />,
    );
    const slider = screen.getByRole('adjustable', { name: 'How much is left' });
    expect(screen.getByText('Remaining: 3 jars')).toBeOnTheScreen();
    expect(slider).toHaveAccessibilityValue({ text: 'Remaining: 3 jars' });

    const step = (actionName: string) =>
      fireEvent(slider, 'accessibilityAction', { nativeEvent: { actionName } });
    step('increment');
    step('decrement');
    fireEvent.press(screen.getByText('Empty'));
    expect(onLevel.mock.calls).toEqual([[5], [3], [EMPTY_LEVEL]]);

    // Past the most it can hold, a mark sets nothing.
    expect(screen.getByTestId('part-8')).toBeDisabled();
  });

  it('slides the last one, which stays the one shown once it is emptied', () => {
    const Jars = () => {
      const [value, setValue] = React.useState('1 1/2');
      return (
        <AmountInput
          value={value}
          onChangeText={setValue}
          unit={{ isDisplayedAsFraction: false, isContainer: true, step: 0.01 }}
        />
      );
    };
    render(<Jars />);
    const field = screen.getByLabelText('Quantity value');

    fireEvent.press(screen.getByText('Empty'));
    expect(field).toHaveDisplayValue('1');
    expect(screen.getByRole('adjustable')).toHaveAccessibilityValue({
      text: 'Empty',
    });

    fireEvent.press(screen.getByText('Full'));
    expect(field).toHaveDisplayValue('2');
  });

  it('steps and slides by whole ones of what is never split', async () => {
    const user = userEvent.setup();
    const props = {
      ...defaultProps,
      value: '1',
      unit: { isDisplayedAsFraction: true, isContainer: false, step: 0.125 },
    };
    const slideDown = () =>
      fireEvent(screen.getByRole('adjustable'), 'accessibilityAction', {
        nativeEvent: { actionName: 'decrement' },
      });
    // A quarter of a dozen is three eggs, and 7/8 is ten and a half.
    render(<AmountInput {...props} wholeOne={1 / 12} />);
    await user.press(screen.getByLabelText('Increase quantity'));
    slideDown();

    // A quarter of a pack of six is one and a half, and 7/8 is over five.
    screen.rerender(<AmountInput {...props} wholeOne={1 / 6} />);
    await user.press(screen.getByLabelText('Increase quantity'));
    slideDown();

    expect(defaultProps.onChangeText.mock.calls).toEqual([
      ['1 1/4'],
      ['0.917'],
      ['2'],
      ['5/6'],
    ]);
  });

  it.each([
    [
      'grams, which no one takes a part of',
      { unit: { isDisplayedAsFraction: false, isContainer: false, step: 1 } },
    ],
    ['people, who are given no unit', {}],
    [
      'sized packages, recorded whole',
      {
        unit: { isDisplayedAsFraction: false, isContainer: true, step: 0.01 },
        wholeOne: 1,
      },
    ],
  ])('gives no slider for %s', (_of, asked) => {
    render(<AmountInput {...defaultProps} {...asked} />);
    expect(screen.queryByRole('adjustable')).toBeNull();
  });
});
