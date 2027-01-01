import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { lightTheme } from '#theme/themes';
import { SegmentedControl } from '../SegmentedControl';

describe('SegmentedControl', () => {
  const options = ['daily', 'weekly', 'monthly'];

  const defaultProps = {
    options,
    value: 'daily',
    onChange: jest.fn(),
  };
  /** Under a heading the caller draws: named for a screen reader only. */
  const named = { ...defaultProps, accessibilityLabel: 'Frequency' };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders all option labels', () => {
    render(<SegmentedControl {...named} />);
    expect(screen.getByText('daily')).toBeTruthy();
    expect(screen.getByText('weekly')).toBeTruthy();
    expect(screen.getByText('monthly')).toBeTruthy();
  });

  it('renders label when provided', () => {
    render(<SegmentedControl {...defaultProps} label="Frequency" />);
    expect(screen.getByText('Frequency')).toBeTruthy();
  });

  it('draws no label when only a screen reader names the group', () => {
    render(<SegmentedControl {...named} />);
    expect(screen.queryByText('Frequency')).toBeNull();
    expect(screen.getByLabelText('Frequency')).toHaveProp(
      'accessibilityRole',
      'radiogroup',
    );
  });

  it('announces each option as a radio, the value checked', () => {
    render(<SegmentedControl {...defaultProps} label="Frequency" />);

    expect(
      screen.getByRole('radio', { name: 'daily', checked: true }),
    ).toBeTruthy();
    expect(
      screen.getByRole('radio', { name: 'weekly', checked: false }),
    ).toBeTruthy();
  });

  it('calls onChange with selected option when pressed', async () => {
    const user = userEvent.setup();
    render(<SegmentedControl {...named} />);
    await user.press(screen.getByText('weekly'));
    expect(defaultProps.onChange).toHaveBeenCalledWith('weekly');
  });

  it('uses formatLabel to display option text', () => {
    const formatLabel = (val: string) =>
      val.charAt(0).toUpperCase() + val.slice(1);
    render(<SegmentedControl {...named} formatLabel={formatLabel} />);
    expect(screen.getByText('Daily')).toBeTruthy();
    expect(screen.getByText('Weekly')).toBeTruthy();
    expect(screen.getByText('Monthly')).toBeTruthy();
  });

  it('applies testID to container', () => {
    render(<SegmentedControl {...named} testID="seg-control" />);
    expect(screen.getByTestId('seg-control')).toBeTruthy();
  });

  it('names each option after the control and its value', async () => {
    const user = userEvent.setup();
    render(<SegmentedControl {...named} testID="seg-control" />);

    const weekly = screen.getByTestId('seg-control-weekly');
    expect(weekly).toBe(
      screen.getByRole('radio', { name: 'weekly', checked: false }),
    );
    await user.press(weekly);
    expect(defaultProps.onChange).toHaveBeenCalledWith('weekly');
  });

  it('renders required indicator when label and required are set', () => {
    render(<SegmentedControl {...defaultProps} label="Type" required />);
    // Label component renders "Type" with nested " *" Text child
    expect(screen.getByText(/Type/)).toBeTruthy();
    expect(screen.getByText(/ \*/)).toBeTruthy();
  });

  // The control clips its segments, so even a compact one is drawn at the
  // platform floor rather than leaning on a slop that could not reach.
  it('takes a touch at the platform floor when compact', () => {
    render(<SegmentedControl {...named} size="compact" />);

    for (const segment of screen.getAllByRole('radio')) {
      expect(segment).toHaveStyle({
        minHeight: lightTheme.sizes.touchTarget.min,
      });
    }
  });

  /** Lays out `option`'s label in these lines, as the platform reports them. */
  const layOut = (option: string, lines: string[]) =>
    fireEvent(screen.getByText(option), 'textLayout', {
      nativeEvent: {
        lines: lines.map(text => ({ text, width: text.length * 10 })),
      },
    });
  const widthIs = (width: number) =>
    fireEvent(screen.getByLabelText('Frequency'), 'layout', {
      nativeEvent: { layout: { width } },
    });

  // At the phone's 200% text, "Comfortable" broke inside the word in a third
  // of the row.
  it('stacks its options while a label would break inside a word', () => {
    render(<SegmentedControl {...named} />);
    const control = screen.getByLabelText('Frequency');

    widthIs(180);
    layOut('monthly', ['month', 'ly']);
    expect(control).toHaveStyle({ flexDirection: 'column' });

    widthIs(600);
    expect(control).toHaveStyle({ flexDirection: 'row' });
  });

  it('keeps its options in a row while labels wrap between words', () => {
    render(<SegmentedControl {...named} />);

    layOut('monthly', ['every ', 'month']);
    layOut('weekly', ['week-', 'long']);

    expect(screen.getByLabelText('Frequency')).toHaveStyle({
      flexDirection: 'row',
    });
  });
});
