'use no memo';
import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { DuplicatePlanSheet } from '../DuplicatePlanSheet';

const t = translateIn('mealPlan');

describe('DuplicatePlanSheet', () => {
  const mockMealPlan = {
    id: 'mp-1',
    name: 'Weekly Plan',
    startsOn: '2025-03-01',
    endsOn: '2025-03-07',
  };

  const defaultProps = {
    visible: true,
    mealPlan: mockMealPlan,
    onClose: jest.fn(),
    onDuplicate: jest.fn(),
    loading: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the sheet title', () => {
    render(<DuplicatePlanSheet {...defaultProps} />);
    expect(screen.getByText('Duplicate plan')).toBeTruthy();
  });

  it('renders the New Plan Name input', () => {
    render(<DuplicatePlanSheet {...defaultProps} />);
    // A required field's label ends in its marker.
    expect(screen.getByText('New plan name', { exact: false })).toBeTruthy();
  });

  it('renders Start Date label', () => {
    render(<DuplicatePlanSheet {...defaultProps} />);
    expect(screen.getByText('Start date')).toBeTruthy();
  });

  it('renders info card text about meal copying', () => {
    render(<DuplicatePlanSheet {...defaultProps} />);
    expect(
      screen.getByText(
        'All meals will be copied to the new date range with the same structure.',
      ),
    ).toBeTruthy();
  });

  it('renders Current Plan section when mealPlan is provided', () => {
    render(<DuplicatePlanSheet {...defaultProps} />);
    expect(screen.getByText('Current plan')).toBeTruthy();
  });

  it('does not render Current Plan section when mealPlan is null', () => {
    render(<DuplicatePlanSheet {...defaultProps} mealPlan={null} />);
    expect(screen.queryByText('Current plan')).toBeNull();
  });

  const duplicateButton = () =>
    screen.getByRole('button', { name: t('duplicatePlan.duplicate') });
  const nameInput = () => screen.getByDisplayValue('Weekly Plan (copy)');
  const weekStep = (label: 'a11y.previousWeek' | 'a11y.nextWeek') =>
    screen.getByRole('button', { name: t(label) });
  const lastDay = (date: string) =>
    screen.getByText(t('duplicatePlan.endDateSubtext', { date }));

  it('holds the duplicate while one is in flight', () => {
    render(<DuplicatePlanSheet {...defaultProps} loading={true} />);
    expect(duplicateButton()).toBeDisabled();
  });

  it('offers Duplicate when not loading', () => {
    render(<DuplicatePlanSheet {...defaultProps} loading={false} />);
    expect(duplicateButton()).toBeEnabled();
  });

  it('calls onClose when close is pressed', async () => {
    const user = userEvent.setup();
    render(<DuplicatePlanSheet {...defaultProps} />);
    await user.press(screen.getByRole('button', { name: t('labels.close') }));
    expect(defaultProps.onClose).toHaveBeenCalled();
    expect(defaultProps.onDuplicate).not.toHaveBeenCalled();
  });

  it('calls onDuplicate with correct data when confirm is pressed after entering name', async () => {
    const user = userEvent.setup();
    render(<DuplicatePlanSheet {...defaultProps} />);
    await user.press(duplicateButton());
    expect(defaultProps.onDuplicate).toHaveBeenCalledWith({
      mealPlanId: 'mp-1',
      newName: 'Weekly Plan (copy)',
      newStartDate: '2025-03-08',
    });
  });

  it('sends the name as typed, trimmed', async () => {
    const user = userEvent.setup();
    render(<DuplicatePlanSheet {...defaultProps} />);
    fireEvent.changeText(nameInput(), '  Spring Plan  ');
    await user.press(duplicateButton());
    const [[sent]] = defaultProps.onDuplicate.mock.calls;
    expect(sent.newName).toBe('Spring Plan');
  });

  it('asks for a name on the field when duplicated without one', async () => {
    const user = userEvent.setup();
    render(<DuplicatePlanSheet {...defaultProps} />);
    fireEvent.changeText(nameInput(), '   ');
    await user.press(duplicateButton());
    expect(
      screen.getByText(t('mealPlan.nameRequiredMessage')),
    ).toBeOnTheScreen();
    expect(defaultProps.onDuplicate).not.toHaveBeenCalled();
    expect(duplicateButton()).toBeEnabled();
  });

  it('opens fresh: the name, week and error go with the closing', async () => {
    const user = userEvent.setup();
    const view = render(<DuplicatePlanSheet {...defaultProps} />);
    fireEvent.changeText(nameInput(), '');
    await user.press(weekStep('a11y.nextWeek'));
    await user.press(duplicateButton());
    expect(
      screen.getByText(t('mealPlan.nameRequiredMessage')),
    ).toBeOnTheScreen();

    view.rerender(<DuplicatePlanSheet {...defaultProps} visible={false} />);
    view.rerender(<DuplicatePlanSheet {...defaultProps} visible={true} />);

    expect(nameInput()).toBeOnTheScreen();
    expect(screen.queryByText(t('mealPlan.nameRequiredMessage'))).toBeNull();
    await user.press(duplicateButton());
    const [[sent]] = defaultProps.onDuplicate.mock.calls;
    expect(sent.newStartDate).toBe('2025-03-08');
  });

  const confirmWith = (mealPlan: typeof mockMealPlan) => {
    const user = userEvent.setup();
    render(<DuplicatePlanSheet {...defaultProps} mealPlan={mealPlan} />);
    return user;
  };

  // The copy starts the day after the source ends and covers as many days.
  // 9 March 2025 is a 23-hour day in the US: the last day is still the 14th.
  it('sends the copy first day as a day key, and shows the last as many days on', async () => {
    const user = confirmWith(mockMealPlan);
    expect(lastDay('Fri, Mar 14')).toBeOnTheScreen();
    await user.press(duplicateButton());

    const [[sent]] = defaultProps.onDuplicate.mock.calls;
    expect(sent.newStartDate).toBe('2025-03-08');
  });

  it('steps the copy a week at a time, across a month boundary', async () => {
    const user = confirmWith({
      ...mockMealPlan,
      startsOn: '2025-03-22',
      endsOn: '2025-03-28',
    });
    await user.press(weekStep('a11y.nextWeek'));
    expect(lastDay('Fri, Apr 11')).toBeOnTheScreen();
    await user.press(duplicateButton());

    const [[sent]] = defaultProps.onDuplicate.mock.calls;
    expect(sent.newStartDate).toBe('2025-04-05');
  });

  it('copies a one-day plan onto one day', async () => {
    const user = confirmWith({
      ...mockMealPlan,
      startsOn: '2025-03-07',
      endsOn: '2025-03-07',
    });
    expect(lastDay('Sat, Mar 8')).toBeOnTheScreen();
    await user.press(duplicateButton());

    const [[sent]] = defaultProps.onDuplicate.mock.calls;
    expect(sent.newStartDate).toBe('2025-03-08');
  });

  it('offers a step to the week before and the week after', () => {
    render(<DuplicatePlanSheet {...defaultProps} />);
    expect(weekStep('a11y.previousWeek')).toBeVisible();
    expect(weekStep('a11y.nextWeek')).toBeVisible();
  });

  it('offers nothing to duplicate when mealPlan is null', () => {
    render(<DuplicatePlanSheet {...defaultProps} mealPlan={null} />);
    expect(
      screen.queryByRole('button', { name: t('duplicatePlan.duplicate') }),
    ).toBeNull();
    expect(defaultProps.onDuplicate).not.toHaveBeenCalled();
  });
});
