'use no memo';
import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { format } from 'date-fns';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import type {
  MealTemplate,
  TemplateMeal,
} from '#entities/mealPlan/domain/mealTemplate';
import { t } from '#i18n';
import { useStore } from '#store';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { TemplatePreviewSheet } from '../TemplatePreviewSheet';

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

const WEEKLY_HEALTHY: MealTemplate = {
  id: 'tmpl-1',
  name: 'Weekly Healthy',
  description: 'A healthy weekly plan',
  category: 'WEEKLY',
  durationDays: 7,
  servings: 4,
  homeId: 'home-1',
  ownerId: 'user-1',
  tags: ['healthy'],
};

/** The template on the device, with the meals given. */
const held = (template: MealTemplate, meals: TemplateMeal[] = []) =>
  aMealTemplate({ ...template, meals });

/** `home-1`, as the device holds it. */
const myHome: Seed = {
  land() {
    holdHomes([{ id: 'home-1', name: 'My Home' }]);
  },
};

type PreviewProps = React.ComponentProps<typeof TemplatePreviewSheet>;

const sheet = (props: Partial<PreviewProps> = {}) => (
  <TemplatePreviewSheet
    visible
    template={WEEKLY_HEALTHY}
    onClose={jest.fn()}
    onConfirm={jest.fn()}
    confirmLoading={false}
    {...props}
  />
);

const renderPreview = (
  props: Partial<PreviewProps> = {},
  seed: Seed[] = [held(WEEKLY_HEALTHY)],
) => renderOnDevice(sheet(props), { seed });

afterEach(() => {
  useStore.setState({ apiReachable: true });
});

describe('TemplatePreviewSheet', () => {
  it('shows the template: its name, description, category, and its days, servings and home', () => {
    renderPreview({}, [held(WEEKLY_HEALTHY), myHome]);

    expect(screen.getByText('Weekly Healthy')).toBeTruthy();
    expect(screen.getByText('A healthy weekly plan')).toBeTruthy();
    expect(screen.getByText('Weekly')).toBeTruthy();
    expect(screen.getByText('7 days · 4 servings · My Home')).toBeTruthy();
  });

  it("leaves the home out of a personal template's line", () => {
    const personal = { ...WEEKLY_HEALTHY, homeId: null };
    renderPreview({ template: personal }, [held(personal)]);

    expect(screen.getByText('7 days · 4 servings')).toBeTruthy();
  });

  it('offers a plan made from it, by name, start date and servings, over a preview of its days', () => {
    renderPreview();

    expect(screen.getByText('Configuration')).toBeTruthy();
    expect(screen.getByText('Plan Name (optional)')).toBeTruthy();
    expect(screen.getByText('Start Date')).toBeTruthy();
    expect(screen.getByText('Servings')).toBeTruthy();
    expect(screen.getByText('Preview')).toBeTruthy();
    expect(screen.getByLabelText('Create Meal Plan')).toBeTruthy();
  });

  it('shows nothing without a template', () => {
    const { toJSON } = renderPreview({ template: null }, []);

    expect(toJSON()).toBeNull();
  });

  it('says a template with no meals has none', () => {
    renderPreview();

    expect(screen.getByText('No meals in this template')).toBeTruthy();
  });

  it('says no "no meals" while its meals are on their way', () => {
    renderPreview({}, []);

    expect(screen.queryByText('No meals in this template')).toBeNull();
  });

  it('says no "no meals" offline, where the template is not on this device', () => {
    useStore.setState({ apiReachable: false });
    renderPreview({}, []);

    expect(screen.queryByText('No meals in this template')).toBeNull();
  });

  it("lists its meals by day: a recipe by its name, else the meal's own", () => {
    renderPreview({}, [
      held(WEEKLY_HEALTHY, [
        aTemplateMeal({
          id: 'item-1',
          mealType: 'BREAKFAST',
          recipe: { id: 'r-1' },
          customMealName: null,
        }),
        aTemplateMeal({
          id: 'item-2',
          mealType: 'LUNCH',
          customMealName: 'Salad',
        }),
      ]),
      aRecipe({ id: 'r-1', name: 'Oatmeal' }),
    ]);

    expect(screen.getByText('Day 1')).toBeTruthy();
    expect(screen.getByText('Oatmeal')).toBeTruthy();
    expect(screen.getByText('Salad')).toBeTruthy();
    expect(screen.getByText('Breakfast')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
  });

  it('makes a plan from the template, starting on the day picked', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn();
    renderPreview({ onConfirm });

    await user.press(screen.getByLabelText('Create Meal Plan'));

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: 'tmpl-1',
        // The plan's first day is the local day picked, as a `LocalDate` key.
        startDate: format(new Date(), 'yyyy-MM-dd'),
      }),
    );
    const [[sent]] = onConfirm.mock.calls;
    expect(sent.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('names the plan and sets its servings as entered', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn();
    renderPreview({ onConfirm });

    fireEvent.changeText(
      screen.getByPlaceholderText('Weekly Healthy'),
      '  Spring Plan  ',
    );
    fireEvent.changeText(screen.getByTestId('servings-input'), '6');
    await user.press(screen.getByLabelText('Create Meal Plan'));

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Spring Plan', servings: 6 }),
    );
  });

  it('opens fresh: the plan settings and the copy form go with the closing', async () => {
    const user = userEvent.setup();
    const view = renderPreview({ onDuplicate: jest.fn() });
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

    view.rerender(sheet({ onDuplicate: jest.fn(), visible: false }));
    view.rerender(sheet({ onDuplicate: jest.fn() }));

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
      renderPreview();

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

    it('refuses a blank copy name, saying so on the field', async () => {
      const user = userEvent.setup();
      const onDuplicate = jest.fn();
      renderPreview({ onDuplicate });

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
      renderPreview({ onDuplicate: jest.fn(), duplicating: true });

      await user.press(
        screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
      );

      expect(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateConfirmButton),
      ).toBeDisabled();
    });
  });
});
