'use no memo';
import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  userEvent,
} from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { alertService } from '#services/alertService';
import { SaveRecipeSheet } from '../SaveRecipeSheet';

const t = translateIn('recipes');

const defaultProps = {
  visible: true,
  onClose: jest.fn(),
  folders: ['Dinner', 'Lunch'],
  availableTags: ['quick', 'easy', 'healthy'],
  onSave: jest.fn().mockResolvedValue(true),
  saving: false,
  recipeName: 'Pasta Carbonara',
};

const tagField = () => screen.getByPlaceholderText('Add tags...');
const close = () => fireEvent.press(screen.getByLabelText(t('labels.close')));
const save = () =>
  userEvent
    .setup()
    .press(screen.getByRole('button', { name: t('labels.save') }));

describe('SaveRecipeSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the Save Recipe title', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Save recipe')).toBeTruthy();
  });

  it('displays the recipe name', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
  });

  it('does not display recipe name when not provided', () => {
    render(<SaveRecipeSheet {...defaultProps} recipeName={undefined} />);
    expect(screen.queryByText('Pasta Carbonara')).toBeNull();
  });

  it('renders folder section with default Favorites selected', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Folder')).toBeTruthy();
    expect(screen.getByText('Favorites')).toBeTruthy();
    expect(screen.getByText('No folder')).toBeTruthy();
    expect(screen.getByText('Dinner')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
  });

  it('renders Create New Folder button', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Create new folder')).toBeTruthy();
  });

  it('renders Tags section', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Tags (optional)')).toBeTruthy();
    expect(screen.getByPlaceholderText('Add tags...')).toBeTruthy();
  });

  it('renders Notes section', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Notes (optional)')).toBeTruthy();
    expect(
      screen.getByPlaceholderText('Add any notes about this recipe...'),
    ).toBeTruthy();
  });

  it.each([
    ['the folder pressed', 'Dinner', 'Dinner'],
    ['no folder', 'No folder', null],
  ])('saves into %s', async (_, pressed, folder) => {
    const user = userEvent.setup();
    render(<SaveRecipeSheet {...defaultProps} />);
    await user.press(screen.getByText(pressed));
    await user.press(screen.getByRole('button', { name: t('labels.save') }));

    expect(defaultProps.onSave).toHaveBeenCalledWith({
      folder,
      tags: undefined,
      notes: undefined,
    });
  });

  it.each([
    ['typed and not created yet', () => undefined, 'Weeknight'],
    [
      'typed, then another picked',
      () => fireEvent.press(screen.getByText('Dinner')),
      'Dinner',
    ],
  ])('files it by a new folder name %s', async (_, then, folder) => {
    render(<SaveRecipeSheet {...defaultProps} />);
    fireEvent.press(screen.getByText(t('labels.createNewFolder')));
    fireEvent.changeText(
      screen.getByPlaceholderText(t('labels.enterFolderName')),
      ' Weeknight ',
    );
    then();
    await save();

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ folder }),
    );
  });

  it('stays open with what was typed when the save is refused', async () => {
    defaultProps.onSave.mockResolvedValueOnce(false);
    render(<SaveRecipeSheet {...defaultProps} />);
    const notes = screen.getByLabelText(t('saveRecipe.notesOptional'), {
      exact: true,
    });
    // As long as the server takes.
    expect(notes).toHaveProp('maxLength', 1000);

    fireEvent.changeText(notes, 'Less salt');
    await save();

    expect(defaultProps.onSave).toHaveBeenCalledTimes(1);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
    expect(notes).toHaveDisplayValue('Less salt');
  });

  it('shows the notes input placeholder', () => {
    render(<SaveRecipeSheet {...defaultProps} />);
    expect(
      screen.getByPlaceholderText('Add any notes about this recipe...'),
    ).toBeTruthy();
  });

  it('shows new folder input when Create New Folder is pressed', async () => {
    const user = userEvent.setup();
    render(<SaveRecipeSheet {...defaultProps} />);
    await user.press(screen.getByText('Create new folder'));
    expect(screen.getByPlaceholderText('Enter folder name...')).toBeTruthy();
    expect(screen.getByText('Create')).toBeTruthy();
  });

  it('deduplicates folders and always shows Favorites first', () => {
    render(
      <SaveRecipeSheet
        {...defaultProps}
        folders={['Favorites', 'Dinner', 'Lunch']}
      />,
    );
    const allFavorites = screen.getAllByText('Favorites');
    // Should only appear once (deduped)
    expect(allFavorites.length).toBe(1);
  });

  it('saves the tags added and the one still being typed', async () => {
    const user = userEvent.setup();
    render(<SaveRecipeSheet {...defaultProps} />);

    // Holding a tag, the field shows no placeholder to find it by.
    const field = tagField();
    await user.type(field, 'quick', { submitEditing: true });
    fireEvent.changeText(field, 'weeknight');
    await save();

    expect(defaultProps.onSave).toHaveBeenCalledWith(
      expect.objectContaining({ tags: ['quick', 'weeknight'] }),
    );
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a folder picked', () => fireEvent.press(screen.getByText('Dinner'))],
    [
      'a tag added',
      () => {
        fireEvent.changeText(tagField(), 'quick');
        fireEvent(tagField(), 'submitEditing');
      },
    ],
    ['a tag half typed', () => fireEvent.changeText(tagField(), 'qui')],
    [
      'notes typed',
      () =>
        fireEvent.changeText(
          screen.getByPlaceholderText(t('labels.addAnyNotesAboutThisRecipe')),
          'Less salt',
        ),
    ],
  ])('asks before a close drops %s', async (_, change) => {
    render(<SaveRecipeSheet {...defaultProps} />);

    change();
    close();

    expect(defaultProps.onClose).not.toHaveBeenCalled();
    const [title, , buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect(title).toBe(t('confirmations.discardChangesTitle'));
    await act(async () => {
      buttons?.[1]?.onPress?.();
    });
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without asking while nothing has changed', () => {
    render(<SaveRecipeSheet {...defaultProps} />);

    close();

    expect(alertService.alert).not.toHaveBeenCalled();
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });
});
