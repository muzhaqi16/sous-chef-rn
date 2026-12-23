import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { requirePlatform } from '#platform/install';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { seedDevice } from '#/test-utils/builders/seed';
import { settledInAct } from '#/test-utils/settledInAct';
import { MarkCookedModal } from '../MarkCookedModal';

const t = translateIn('recipes');

/** The servings field, by the default its placeholder offers. */
const servingsField = () =>
  screen.getByPlaceholderText(
    t('markCookedModal.servingsPlaceholderPrefix', { count: 4 }),
  );

/** Replaces what the servings field holds with `text`. */
async function enterServings(text: string) {
  const user = userEvent.setup();
  await user.clear(servingsField());
  if (text) await user.type(servingsField(), text);
}

// The form validates, then awaits the cook's answer; the press settles both.
const confirm = () =>
  settledInAct(() =>
    fireEvent.press(screen.getByTestId(recipesTestIDs.cookConfirm)),
  );

const renderModal = (
  onConfirm = jest.fn(),
  { wholeServings = false }: { wholeServings?: boolean } = {},
) => {
  render(
    <MarkCookedModal
      visible
      recipeName="Soup"
      defaultServings={4}
      wholeServings={wholeServings}
      onClose={jest.fn()}
      onConfirm={onConfirm}
    />,
  );
  return onConfirm;
};

describe('MarkCookedModal servings', () => {
  // The parser reports a value it cannot read with the same `null` the empty
  // field uses, so the guard against it has to separate the two — otherwise
  // the pantry is deducted for a serving count nobody entered. Each is a start
  // of a quantity, which the field lets the person type.
  it.each(['1 1/', '1/', '3/0'])(
    'reports %s on the field instead of cooking the default',
    async unreadable => {
      const onConfirm = renderModal();

      await enterServings(unreadable);
      await confirm();

      expect(screen.getByText(t('errors.field.servings'))).toBeVisible();
      expect(onConfirm).not.toHaveBeenCalled();
    },
  );

  it('cooks the recipe default when the field is left empty', async () => {
    const onConfirm = renderModal();

    await enterServings('');
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ servings: 4 }),
    );
  });

  // A sloppy separator run is READ, not refused: the field keeps one
  // separator, so this is not the unreadable case.
  it('reads a doubled decimal separator rather than refusing it', async () => {
    const onConfirm = renderModal();

    await enterServings('2..0');
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ servings: 2 }),
    );
  });

  it('cooks the entered amount when it can be read', async () => {
    const onConfirm = renderModal();

    await enterServings('3');
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ servings: 3 }),
    );
  });

  // A recipe cook's servings are a Float: half a batch scales the deduction.
  it.each([
    ['1.5', 1.5],
    ['1 1/2', 1.5],
  ])('cooks %s servings of a recipe', async (fractional, servings) => {
    const onConfirm = renderModal();

    await enterServings(fractional);
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ servings }),
    );
  });

  it('refuses zero servings on the field', async () => {
    const onConfirm = renderModal();

    await enterServings('0');
    await confirm();

    expect(screen.getByText(t('errors.field.servings'))).toBeVisible();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  // A planned meal's servings are an Int: a fraction refuses the whole request.
  // Confirm stays pressable; the field says why it did not go.
  it.each(['1.5', '1 1/2'])(
    'refuses %s servings of a planned meal on the field',
    async fractional => {
      const onConfirm = renderModal(jest.fn(), { wholeServings: true });

      await enterServings(fractional);
      expect(screen.getByTestId(recipesTestIDs.cookConfirm)).toBeEnabled();
      await confirm();

      expect(screen.getByText(t('errors.field.servingsMade'))).toBeVisible();
      expect(onConfirm).not.toHaveBeenCalled();
    },
  );
});

// The sheet holds what was entered until the cook is taken.
describe('MarkCookedModal while the cook settles', () => {
  const renderWith = (
    onConfirm: jest.Mock,
    { hasPantry = true }: { hasPantry?: boolean } = {},
  ) => {
    const onClose = jest.fn();
    render(
      <MarkCookedModal
        visible
        recipeName="Soup"
        defaultServings={4}
        hasPantry={hasPantry}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );
    return onClose;
  };
  it('offers to deduct, and to skip the review only with an account, whose server picks the stacks', () => {
    renderWith(jest.fn());
    expect(
      screen.getByLabelText(t('markCookedModal.smartDeduction')),
    ).toBeVisible();

    act(() => seedDevice(aDeviceProfile()));

    expect(
      screen.getByLabelText(t('markCookedModal.deductFromPantry')),
    ).toBeChecked();
    expect(
      screen.queryByLabelText(t('markCookedModal.smartDeduction')),
    ).toBeNull();
    expect(servingsField()).toBeVisible();
  });

  it('closes once the cook is taken', async () => {
    const onClose = renderWith(jest.fn().mockResolvedValue('done'));

    await confirm();

    expect(onClose).toHaveBeenCalled();
  });

  it('stays open with what was entered when the cook is refused', async () => {
    const onConfirm = jest.fn().mockResolvedValue('retry');
    const onClose = renderWith(onConfirm);

    await enterServings('3');
    await confirm();

    expect(onConfirm).toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(servingsField()).toHaveDisplayValue('3');
  });

  // Confirmed again, the cook deducts unreviewed, as the sheet then says.
  it('turns the review off and says why when it could not load', async () => {
    const announce = jest.spyOn(requirePlatform('screenReader'), 'announce');
    const onConfirm = jest.fn().mockResolvedValue('reviewUnavailable');
    const onClose = renderWith(onConfirm);

    await confirm();

    expect(
      screen.getByTestId(recipesTestIDs.cookReviewUnavailable),
    ).toHaveTextContent(t('markCookedModal.reviewUnavailable'));
    // A screen reader is told too: the caption appears where focus is not.
    expect(announce).toHaveBeenCalledWith(
      t('markCookedModal.reviewUnavailable'),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(
      screen.getByLabelText(t('markCookedModal.smartDeduction')),
    ).toHaveProp('value', false);
    onConfirm.mockResolvedValue('done');
    await confirm();
    expect(onClose).toHaveBeenCalled();
    expect(onConfirm).toHaveBeenLastCalledWith(
      expect.objectContaining({ useGranularDeduction: false }),
    );
  });
});
