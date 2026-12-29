import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { RecipeStepList } from '../RecipeStepList';

const t = translateIn('recipes');

const onEditStep = jest.fn();
const onRemoveStep = jest.fn();
const step = {
  id: 'tmp-1',
  instruction: 'Whisk the eggs',
  section: 'Batter',
  sortOrder: 0,
};

const renderList = () =>
  render(
    <RecipeStepList
      steps={[step]}
      onEditStep={onEditStep}
      onRemoveStep={onRemoveStep}
      onAddStep={jest.fn()}
    />,
  );

const remove = () =>
  screen.getByRole('button', {
    name: t('a11y.removeNamed', { name: step.instruction }),
  });
const edit = () => screen.getByRole('button', { name: step.instruction });

beforeEach(() => jest.clearAllMocks());

// Remove inside the edit press would be swallowed by it, for a screen reader
// and a tap alike.
describe('RecipeStepList', () => {
  it('shows the heading a step falls under', () => {
    renderList();
    expect(screen.getByRole('header', { name: 'Batter' })).toBeOnTheScreen();
  });

  it('reaches the remove button apart from the step’s edit press', () => {
    renderList();
    expect(edit()).not.toContainElement(remove());
  });

  it('removes the step without editing it, and the step’s press edits', async () => {
    const user = userEvent.setup();
    renderList();

    await user.press(remove());
    expect(onRemoveStep).toHaveBeenCalledWith('tmp-1');
    expect(onEditStep).not.toHaveBeenCalled();

    await user.press(edit());
    expect(onEditStep).toHaveBeenCalledWith(step);
  });
});
