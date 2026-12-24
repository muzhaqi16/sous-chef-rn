'use no memo';
import React from 'react';
import {
  render,
  screen,
  fireEvent,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { MacroTargetsSheet } from '#features/profile/components/MacroTargetsSheet/MacroTargetsSheet';

const t = translateIn('profile');

/** The calories field, by the hint it shows while empty. */
const calories = () =>
  screen.getByPlaceholderText(t('macroTargets.caloriesPlaceholder'));

describe('MacroTargetsSheet', () => {
  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    onSave: jest.fn(() => Promise.resolve(true)),
    initialValues: {},
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('re-seeding while open', () => {
    // The screen builds `initialValues` as a literal, so every profile refetch
    // hands the sheet a new object describing the same targets.
    it('keeps typed input when the same targets arrive as a new object', () => {
      const { rerender } = render(
        <MacroTargetsSheet
          {...defaultProps}
          initialValues={{ calorieTarget: 2000 }}
        />,
      );

      fireEvent.changeText(calories(), '2500');

      rerender(
        <MacroTargetsSheet
          {...defaultProps}
          initialValues={{ calorieTarget: 2000 }}
        />,
      );

      expect(calories()).toHaveDisplayValue('2500');
    });

    it('seeds from the targets when it opens', () => {
      const { rerender } = render(
        <MacroTargetsSheet
          {...defaultProps}
          visible={false}
          initialValues={{ calorieTarget: 1800 }}
        />,
      );

      rerender(
        <MacroTargetsSheet
          {...defaultProps}
          visible={true}
          initialValues={{ calorieTarget: 1800 }}
        />,
      );

      expect(calories()).toHaveDisplayValue('1800');
    });
  });

  it('renders the title', () => {
    render(<MacroTargetsSheet {...defaultProps} />);
    expect(screen.getByText('Macro targets')).toBeTruthy();
  });

  it('renders description text', () => {
    render(<MacroTargetsSheet {...defaultProps} />);
    expect(
      screen.getByText('Set your daily nutrition goals (optional)'),
    ).toBeTruthy();
  });

  it('renders all four macro input fields', () => {
    render(<MacroTargetsSheet {...defaultProps} />);
    expect(screen.getByText('Daily calories (kcal)')).toBeTruthy();
    expect(screen.getByText('Protein (g)')).toBeTruthy();
    expect(screen.getByText('Carbs (g)')).toBeTruthy();
    expect(screen.getByText('Fat (g)')).toBeTruthy();
  });

  it('renders save button', () => {
    render(<MacroTargetsSheet {...defaultProps} />);
    expect(screen.getByLabelText('Save')).toBeTruthy();
  });

  it('renders without initial values', () => {
    render(<MacroTargetsSheet {...defaultProps} initialValues={undefined} />);
    expect(screen.getByText('Macro targets')).toBeTruthy();
  });

  it('calls onClose when cancel is pressed', async () => {
    const user = userEvent.setup();
    render(<MacroTargetsSheet {...defaultProps} />);
    const cancelBtn = screen.getByLabelText('Close');
    await user.press(cancelBtn);
    expect(defaultProps.onClose).toHaveBeenCalled();
  });
});
