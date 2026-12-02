'use no memo';
import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { t } from '#i18n';
import type { MealTemplateDisplayFragment } from '#features/mealPlan/graphql/mealPlanFragments.generated';
import {
  MembershipRole,
  TemplateCategory,
} from '#graphql/generated/schemaTypes';
import { alertService } from '#services/alertService';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { useMealTemplate } from '#features/mealPlan/hooks/useMealTemplate';
import { TemplatePreviewSheet } from '../TemplatePreviewSheet';
import { format } from 'date-fns';

jest.mock('#hooks/ui/useSharedBottomSheetConfigs', () => ({
  useSharedBottomSheetConfigs: () => ({ damping: 80, stiffness: 500 }),
}));

jest.mock('#components/molecules/DatePickerField', () => {
  const RN = require('react-native');
  const R = require('react');
  return {
    DatePickerField: ({ label }: { label?: string }) =>
      R.createElement(RN.View, null, R.createElement(RN.Text, null, label)),
  };
});

jest.mock('#components/molecules/EditableCounter', () => {
  const RN = require('react-native');
  const R = require('react');
  return {
    EditableCounter: ({
      label,
      value,
      onChangeText,
    }: {
      label?: string;
      value?: string;
      onChangeText?: (text: string) => void;
    }) =>
      R.createElement(
        RN.View,
        null,
        R.createElement(RN.Text, null, label),
        R.createElement(RN.TextInput, {
          value,
          onChangeText,
          testID: 'servings-input',
        }),
      ),
  };
});

const mockLoadedEmptyTemplate = () => ({
  groupedByDay: [],
  loading: false,
  error: undefined,
  hasResult: true,
  refetch: jest.fn(),
});

jest.mock('#features/mealPlan/hooks/useMealTemplate', () => ({
  useMealTemplate: jest.fn(() => mockLoadedEmptyTemplate()),
}));

jest.mock('#components/atoms/Icon', () => ({
  Icon: (props: { name: string }) => {
    const RN = require('react-native');
    return require('react').createElement(
      RN.Text,
      { testID: `icon-${props.name}` },
      props.name,
    );
  },
}));

describe('TemplatePreviewSheet', () => {
  const mockTemplate: MealTemplateDisplayFragment = {
    __typename: 'MealTemplate',
    version: 1,
    id: 'tmpl-1',
    name: 'Weekly Healthy',
    description: 'A healthy weekly plan',
    category: TemplateCategory.Weekly,
    durationDays: 7,
    defaultServings: 4,
    tags: ['healthy'],
    usageCount: 3,
    lastUsedAt: null,
    homeId: 'home-1',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    home: {
      __typename: 'Home',
      version: 1,
      id: 'home-1',
      name: 'My Home',
      myMembership: {
        __typename: 'Membership',
        version: 1,
        id: 'mem-1',
        role: MembershipRole.Owner,
      },
    },
    user: { __typename: 'User', id: 'user-1' },
  };

  const defaultProps = {
    visible: true,
    template: mockTemplate,
    onClose: jest.fn(),
    onConfirm: jest.fn(),
    confirmLoading: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .mocked(useMealTemplate)
      .mockImplementation(() => mockLoadedEmptyTemplate());
  });

  it('renders the template name', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Weekly Healthy')).toBeTruthy();
  });

  it('renders the template description when provided', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('A healthy weekly plan')).toBeTruthy();
  });

  it('renders the meta row with duration, servings, and home name', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('7 days · 4 servings · My Home')).toBeTruthy();
  });

  it('renders category text', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Weekly')).toBeTruthy();
  });

  it('renders Configuration section', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Configuration')).toBeTruthy();
  });

  it('renders Preview section', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Preview')).toBeTruthy();
  });

  it('renders Plan Name input', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Plan Name (optional)')).toBeTruthy();
  });

  it('renders Start Date picker', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Start Date')).toBeTruthy();
  });

  it('renders Servings counter', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Servings')).toBeTruthy();
  });

  it('renders Create Meal Plan button', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByLabelText('Create Meal Plan')).toBeTruthy();
  });

  it('returns null when template is null', () => {
    const { toJSON } = render(
      <TemplatePreviewSheet {...defaultProps} template={null} />,
    );
    expect(toJSON()).toBeNull();
  });

  it('renders empty preview message when no meals', () => {
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('No meals in this template')).toBeTruthy();
  });

  it('renders loading indicator when template data is loading', () => {
    const {
      useMealTemplate: mockedTemplateRead,
    } = require('#features/mealPlan/hooks/useMealTemplate');
    mockedTemplateRead.mockReturnValue({
      groupedByDay: [],
      loading: true,
      hasResult: false,
      refetch: jest.fn(),
    });
    render(<TemplatePreviewSheet {...defaultProps} />);
    // ActivityIndicator should be rendered (no "No meals" text)
    expect(screen.queryByText('No meals in this template')).toBeNull();
  });

  it('renders day-by-day preview when groupedByDay has items', () => {
    const {
      useMealTemplate: mockedTemplateRead,
    } = require('#features/mealPlan/hooks/useMealTemplate');
    mockedTemplateRead.mockReturnValue({
      groupedByDay: [
        {
          dayOffset: 0,
          items: [
            {
              id: 'item-1',
              mealType: 'BREAKFAST',
              recipe: { name: 'Oatmeal' },
              customMealName: null,
            },
            {
              id: 'item-2',
              mealType: 'LUNCH',
              recipe: null,
              customMealName: 'Salad',
            },
          ],
        },
      ],
      loading: false,
      hasResult: true,
      refetch: jest.fn(),
    });
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.getByText('Day 1')).toBeTruthy();
    expect(screen.getByText('Oatmeal')).toBeTruthy();
    expect(screen.getByText('Salad')).toBeTruthy();
    expect(screen.getByText('Breakfast')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
  });

  it('offers a retry, not "no meals", when the template fetch failed', async () => {
    const user = userEvent.setup();
    const refetch = jest.fn();
    jest.mocked(useMealTemplate).mockReturnValue({
      groupedByDay: [],
      loading: false,
      error: new Error('500'),
      hasResult: false,
      refetch,
    });
    render(<TemplatePreviewSheet {...defaultProps} />);
    expect(screen.queryByText('No meals in this template')).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('renders meta text without home name when home is null', () => {
    const templateNoHome = { ...mockTemplate, home: null };
    render(
      <TemplatePreviewSheet {...defaultProps} template={templateNoHome} />,
    );
    expect(screen.getByText('7 days · 4 servings')).toBeTruthy();
  });

  it('calls onConfirm when Create Meal Plan is pressed', async () => {
    const user = userEvent.setup();
    render(<TemplatePreviewSheet {...defaultProps} />);
    await user.press(screen.getByLabelText('Create Meal Plan'));
    expect(defaultProps.onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: 'tmpl-1',
        // The plan's first day is the local day picked, as a `LocalDate` key.
        startDate: format(new Date(), 'yyyy-MM-dd'),
      }),
    );
    const [[sent]] = defaultProps.onConfirm.mock.calls;
    expect(sent.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('names the plan and sets its servings as entered', async () => {
    const user = userEvent.setup();
    render(<TemplatePreviewSheet {...defaultProps} />);
    fireEvent.changeText(
      screen.getByPlaceholderText('Weekly Healthy'),
      '  Spring Plan  ',
    );
    fireEvent.changeText(screen.getByTestId('servings-input'), '6');
    await user.press(screen.getByLabelText('Create Meal Plan'));
    expect(defaultProps.onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Spring Plan', servings: 6 }),
    );
  });

  it('opens fresh: the plan settings and the copy form go with the closing', async () => {
    const user = userEvent.setup();
    const sheet = (visible: boolean) => (
      <TemplatePreviewSheet
        {...defaultProps}
        visible={visible}
        onDuplicate={jest.fn()}
      />
    );
    const view = render(sheet(true));
    fireEvent.changeText(screen.getByPlaceholderText('Weekly Healthy'), 'X');
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
    );
    await user.clear(
      screen.getByTestId(mealPlanTestIDs.templateDuplicateNameInput),
    );
    await user.press(
      screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
    );
    expect(
      screen.getByText(t('mealTemplateBuilder.nameRequiredMessage')),
    ).toBeOnTheScreen();

    view.rerender(sheet(false));
    view.rerender(sheet(true));

    expect(screen.getByPlaceholderText('Weekly Healthy')).toHaveDisplayValue(
      '',
    );
    expect(
      screen.queryByTestId(mealPlanTestIDs.templateDuplicateNameInput),
    ).toBeNull();
    expect(
      screen.queryByText(t('mealTemplateBuilder.nameRequiredMessage')),
    ).toBeNull();
  });

  describe('management actions', () => {
    it('offers none when no handler is passed', () => {
      render(<TemplatePreviewSheet {...defaultProps} />);
      expect(
        screen.queryByTestId(mealPlanTestIDs.templatePreviewEditButton),
      ).toBeNull();
      expect(
        screen.queryByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
      ).toBeNull();
      expect(
        screen.queryByTestId(mealPlanTestIDs.templatePreviewDeleteButton),
      ).toBeNull();
    });

    it('opens the builder for this template', async () => {
      const user = userEvent.setup();
      const onEdit = jest.fn();
      render(<TemplatePreviewSheet {...defaultProps} onEdit={onEdit} />);
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewEditButton),
      );
      expect(onEdit).toHaveBeenCalledWith('tmpl-1');
    });

    it('deletes only once the confirmation is accepted', async () => {
      const user = userEvent.setup();
      const onDelete = jest.fn();
      render(<TemplatePreviewSheet {...defaultProps} onDelete={onDelete} />);
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewDeleteButton),
      );

      expect(onDelete).not.toHaveBeenCalled();
      const alert = jest.mocked(alertService.alert);
      expect(alert).toHaveBeenCalledTimes(1);
      const [title, message, buttons] = alert.mock.calls[0] ?? [];
      expect(title).toBe('Delete Template');
      expect(message).toContain('Weekly Healthy');

      buttons?.find(b => b.style === 'cancel')?.onPress?.();
      expect(onDelete).not.toHaveBeenCalled();

      buttons?.find(b => b.style === 'destructive')?.onPress?.();
      expect(onDelete).toHaveBeenCalledWith('tmpl-1');
    });

    it('duplicates under a default copy name the user can change', async () => {
      const user = userEvent.setup();
      const onDuplicate = jest.fn();
      render(
        <TemplatePreviewSheet {...defaultProps} onDuplicate={onDuplicate} />,
      );
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
      );

      const nameInput = screen.getByTestId(
        mealPlanTestIDs.templateDuplicateNameInput,
      );
      expect(nameInput.props.value).toBe('Weekly Healthy (Copy)');

      await user.clear(nameInput);
      await user.type(nameInput, '  Spring Week ');
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
      );
      expect(onDuplicate).toHaveBeenCalledWith('tmpl-1', 'Spring Week');
    });

    it('refuses a blank copy name, saying so on the field', async () => {
      const user = userEvent.setup();
      const onDuplicate = jest.fn();
      render(
        <TemplatePreviewSheet {...defaultProps} onDuplicate={onDuplicate} />,
      );
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
      );
      await user.clear(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateNameInput),
      );
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
      );
      expect(onDuplicate).not.toHaveBeenCalled();
      expect(
        screen.getByText(t('mealTemplateBuilder.nameRequiredMessage')),
      ).toBeOnTheScreen();
      expect(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
      ).toBeEnabled();
    });

    it('holds the copy while one is in flight', async () => {
      const user = userEvent.setup();
      render(
        <TemplatePreviewSheet
          {...defaultProps}
          onDuplicate={jest.fn()}
          duplicating
        />,
      );
      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
      );
      expect(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
      ).toBeDisabled();
    });
  });
});
