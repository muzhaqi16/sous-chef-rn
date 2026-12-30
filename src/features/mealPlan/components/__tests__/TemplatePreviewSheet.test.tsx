'use no memo';

import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { format } from 'date-fns';
import { aHome } from '#/test-utils/builders/home';
import { aMealTemplate, aTemplateMeal } from '#/test-utils/builders/mealPlan';
import { aRecipe } from '#/test-utils/builders/recipe';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import type {
  MealTemplate,
  TemplateMeal,
} from '#entities/mealPlan/domain/mealTemplate';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { mealPlanTestIDs } from '#features/mealPlan/testIDs';
import { formatMonthDayYear } from '#utils/formatters/date';
import { TemplatePreviewSheet } from '../TemplatePreviewSheet';

const t = translateIn('mealPlan');

const WEEKLY_HEALTHY: MealTemplate = {
  id: 'tmpl-1',
  name: 'Weekly Healthy',
  description: 'A healthy weekly plan',
  templateCategory: 'WEEKLY',
  durationDays: 7,
  servings: 4,
  homeId: 'home-1',
  ownerId: 'user-1',
  tags: ['healthy'],
};

/** The template on the device, with the meals given. */
const held = (template: MealTemplate, meals: TemplateMeal[] = []) =>
  aMealTemplate({ ...template, meals });

const myHome = aHome({ id: 'home-1', name: 'My Home' });

/** The servings counter's field, which starts at the template's. */
const servings = () => screen.getByLabelText(t('labels.servings'));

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
    expect(screen.getByText('Plan name (optional)')).toBeTruthy();
    expect(screen.getByText(/^Start date/)).toBeTruthy();
    expect(screen.getByText(formatMonthDayYear(new Date()))).toBeTruthy();
    expect(servings()).toHaveDisplayValue('4');
    expect(screen.getByText('Preview')).toBeTruthy();
    expect(screen.getByLabelText('Create meal plan')).toBeTruthy();
  });

  it('shows nothing without a template', () => {
    renderPreview({ template: null }, []);

    expect(
      screen.queryByTestId(mealPlanTestIDs.templatePreviewConfirmButton),
    ).toBeNull();
    expect(screen.queryByText('Preview')).toBeNull();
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

    await user.press(screen.getByLabelText('Create meal plan'));

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: 'tmpl-1',
        // The plan's first day is the local day picked, as a `LocalDate` key.
        startsOn: format(new Date(), 'yyyy-MM-dd'),
      }),
    );
    const [[sent]] = onConfirm.mock.calls;
    expect(sent.startsOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('names the plan and sets its servings as entered', async () => {
    const user = userEvent.setup();
    const onConfirm = jest.fn();
    renderPreview({ onConfirm });
    const name = screen.getByPlaceholderText('Weekly Healthy');

    fireEvent.changeText(name, 'n'.repeat(256));
    fireEvent.changeText(servings(), '2.5');
    await user.press(screen.getByLabelText('Create meal plan'));
    expect(
      screen.getByText(t('errors.textTooLong', { max: 255 })),
    ).toBeOnTheScreen();
    expect(screen.getByText(t('errors.field.servingsMade'))).toBeOnTheScreen();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.changeText(name, '  Spring Plan  ');
    fireEvent.changeText(servings(), '6');
    await user.press(screen.getByLabelText('Create meal plan'));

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

    it('goes back to the plan settings, asking first over a changed copy name', async () => {
      const user = userEvent.setup();
      const alert = jest.mocked(alertService.alert);
      alert.mockClear();
      const onClose = jest.fn();
      renderPreview({ onDuplicate: jest.fn(), onClose });
      const openCopyForm = () =>
        user.press(
          screen.getByTestId(mealPlanTestIDs.templatePreviewDuplicateButton),
        );
      const goBack = () =>
        user.press(screen.getByLabelText(t('labels.goBack')));
      const copyName = () =>
        screen.queryByTestId(mealPlanTestIDs.templateDuplicateNameInput);
      fireEvent.changeText(screen.getByPlaceholderText('Weekly Healthy'), 'X');

      await openCopyForm();
      await goBack();
      expect(alert).not.toHaveBeenCalled();
      expect(copyName()).toBeNull();

      await openCopyForm();
      fireEvent.changeText(
        screen.getByTestId(mealPlanTestIDs.templateDuplicateNameInput),
        'Summer',
      );
      await goBack();
      expect(copyName()).toHaveDisplayValue('Summer');
      const [title, , buttons] = alert.mock.calls.at(-1) ?? [];
      expect(title).toBe(t('confirmations.discardChangesTitle'));
      act(() => {
        buttons
          ?.find(button => button.text === t('labels.discard'))
          ?.onPress?.();
      });

      expect(copyName()).toBeNull();
      expect(screen.getByPlaceholderText('Weekly Healthy')).toHaveDisplayValue(
        'X',
      );
      // The plan form's own entries are still asked about.
      await user.press(screen.getByLabelText(t('labels.close')));
      expect(alert).toHaveBeenCalledTimes(2);
      expect(onClose).not.toHaveBeenCalled();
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
