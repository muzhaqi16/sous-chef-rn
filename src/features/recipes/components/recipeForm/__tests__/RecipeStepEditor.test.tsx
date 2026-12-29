import React from 'react';
import {
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import type { StepFormState } from '#features/recipes/types';
import { RecipeStepEditor } from '../RecipeStepEditor';

const t = translateIn('recipes');

const onSave = jest.fn();

const editor = (visible: boolean, step?: StepFormState) => (
  <RecipeStepEditor
    visible={visible}
    step={step}
    lastSection="Sauce"
    onDismiss={jest.fn()}
    onSave={onSave}
  />
);
const renderEditor = (step?: StepFormState) => render(editor(true, step));

const instruction = () =>
  screen.getByPlaceholderText(t('recipes.stepInstructionPlaceholder'));
const section = () =>
  screen.getByPlaceholderText(t('recipes.sectionPlaceholder'));
const save = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.save')));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('RecipeStepEditor', () => {
  it('adds a step as typed, trimmed, under the heading the last one has', async () => {
    renderEditor();
    expect(screen.getByText(t('recipes.addStep'))).toBeTruthy();
    fireEvent.changeText(instruction(), '  Whisk the eggs  ');
    await save();
    expect(onSave).toHaveBeenCalledWith({
      // A step the form adds holds a temporary id until the recipe saves.
      id: expect.stringMatching(/^temp-step-./),
      instruction: 'Whisk the eggs',
      section: 'Sauce',
      sortOrder: 0,
    });
  });

  it('asks for the instruction on the field when saved without one', async () => {
    renderEditor();
    await save();
    expect(
      screen.getByText(t('recipes.instructionRequired')),
    ).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('edits a step and its heading under its own id', async () => {
    renderEditor({
      id: 'step-3',
      instruction: 'Boil water',
      section: '',
      sortOrder: 2,
    });
    expect(screen.getByText(t('recipes.editStep'))).toBeTruthy();
    expect(instruction()).toHaveDisplayValue('Boil water');
    expect(section()).toHaveDisplayValue('');
    fireEvent.changeText(instruction(), 'Boil salted water');
    fireEvent.changeText(section(), 'Pasta');
    await save();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'step-3',
        instruction: 'Boil salted water',
        section: 'Pasta',
      }),
    );
  });

  it('opens fresh: what was typed and its error go with the closing', async () => {
    const view = renderEditor();
    fireEvent.changeText(instruction(), '  ');
    await save();
    expect(
      screen.getByText(t('recipes.instructionRequired')),
    ).toBeOnTheScreen();

    view.rerender(editor(false));
    view.rerender(editor(true));

    expect(instruction()).toHaveDisplayValue('');
    expect(screen.queryByText(t('recipes.instructionRequired'))).toBeNull();
  });
});
