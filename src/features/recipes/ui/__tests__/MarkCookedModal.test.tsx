import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { recipesTestIDs } from '#features/recipes/testIDs';
import { settledInAct } from '#/test-utils/settledInAct';
import { MarkCookedModal } from '../MarkCookedModal';

const t = translateIn('recipes');

/** Completing a meal of soup planned for four. */
function openModal() {
  const onConfirm = jest.fn();
  const onClose = jest.fn();
  render(
    <MarkCookedModal
      visible
      recipeName="Soup"
      defaultServings={4}
      onClose={onClose}
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm, onClose };
}

/** Replaces what the servings field holds with `text`. */
async function enterServings(text: string) {
  const user = userEvent.setup();
  const field = screen.getByTestId(recipesTestIDs.cookServings);
  await user.clear(field);
  if (text) await user.type(field, text);
}

// The form validates before it confirms; the press settles both.
const confirm = () =>
  settledInAct(() =>
    fireEvent.press(screen.getByTestId(recipesTestIDs.cookConfirm)),
  );

describe('MarkCookedModal', () => {
  it.each([
    ['the servings planned when the field is empty', '', 4],
    ['the servings entered', '3', 3],
    ['a doubled decimal separator as one', '2..0', 2],
  ])('completes the meal with %s', async (_, entered, servings) => {
    const { onConfirm, onClose } = openModal();

    await enterServings(entered);
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith({
      servings,
      shouldDeductFromPantry: true,
      notes: undefined,
    });
    expect(onClose).toHaveBeenCalled();
  });

  it('leaves the pantry alone once the deduction is switched off', async () => {
    const { onConfirm } = openModal();

    fireEvent(
      screen.getByLabelText(t('markCookedModal.deductFromPantry')),
      'valueChange',
      false,
    );
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ shouldDeductFromPantry: false }),
    );
  });

  // A planned meal's servings are an Int: a fraction refuses the whole request,
  // and text nobody can read must not cook the servings planned.
  it.each(['1.5', '1 1/2', '1 1/', '3/0', '0'])(
    'refuses %s servings on the field',
    async refused => {
      const { onConfirm } = openModal();

      await enterServings(refused);
      await confirm();

      expect(screen.getByText(t('errors.field.servingsMade'))).toBeVisible();
      expect(onConfirm).not.toHaveBeenCalled();
    },
  );

  it('takes a note up to 1000 characters, and says so past that', async () => {
    const { onConfirm } = openModal();
    const noteOf = (length: number) =>
      fireEvent.changeText(
        screen.getByPlaceholderText(t('markCookedModal.notesPlaceholder')),
        'x'.repeat(length),
      );

    noteOf(1001);
    await confirm();
    expect(screen.getByText(/1000/)).toBeVisible();
    expect(onConfirm).not.toHaveBeenCalled();

    noteOf(1000);
    await confirm();
    expect(onConfirm).toHaveBeenCalledWith(
      expect.objectContaining({ notes: 'x'.repeat(1000) }),
    );
  });
});
