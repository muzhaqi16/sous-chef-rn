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
import { ManageRecipeSheet } from '#features/recipes/components/modals/ManageRecipeSheet/ManageRecipeSheet';

const t = translateIn('recipes');

jest.mock('@react-native-vector-icons/ionicons', () => ({
  __esModule: true,
  default: 'Icon',
  Ionicons: 'Icon',
}));

describe('ManageRecipeSheet', () => {
  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    folders: ['Dinner', 'Lunch'],
    availableTags: ['quick', 'easy', 'healthy'],
    currentFolder: null as string | null,
    currentTags: [] as string[],
    currentNotes: null as string | null,
    currentRating: null as number | null,
    onUpdateFolder: jest.fn().mockResolvedValue(undefined),
    onUpdateTags: jest.fn().mockResolvedValue(undefined),
    onUpdateNotes: jest.fn().mockResolvedValue(undefined),
    onUpdateRating: jest.fn().mockResolvedValue(undefined),
    onRemove: jest.fn().mockResolvedValue(undefined),
    updating: false,
    recipeName: 'Pasta Carbonara',
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders Manage Recipe title', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Manage recipe')).toBeTruthy();
  });

  it('displays the recipe name', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
  });

  it('renders Your Rating section', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Your rating')).toBeTruthy();
  });

  it('renders Folder section with options', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Folder')).toBeTruthy();
    expect(screen.getByText('No folder')).toBeTruthy();
    expect(screen.getByText('Favorites')).toBeTruthy();
    expect(screen.getByText('Dinner')).toBeTruthy();
    expect(screen.getByText('Lunch')).toBeTruthy();
  });

  it('renders Tags section', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Tags')).toBeTruthy();
    expect(
      screen.getByPlaceholderText(t('manageRecipe.tagsPlaceholder')),
    ).toBeTruthy();
  });

  it('renders Notes section', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Notes')).toBeTruthy();
  });

  it('renders Create New Folder button', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Create new folder')).toBeTruthy();
  });

  it('says it is updating while a write is out, and still takes a tag and notes typed then', async () => {
    render(<ManageRecipeSheet {...defaultProps} updating={true} />);
    expect(screen.getByText('Updating...')).toBeTruthy();
    const user = userEvent.setup();

    await user.type(
      screen.getByPlaceholderText(t('manageRecipe.tagsPlaceholder')),
      'quick',
      { submitEditing: true },
    );
    await user.type(
      screen.getByPlaceholderText(t('labels.addAnyNotesAboutThisRecipe')),
      'Less salt',
    );

    expect(defaultProps.onUpdateTags).toHaveBeenCalledWith(['quick']);
    expect(
      screen.getByPlaceholderText(t('labels.addAnyNotesAboutThisRecipe')),
    ).toHaveDisplayValue('Less salt');
  });

  it('does not show updating banner when updating is false', () => {
    render(<ManageRecipeSheet {...defaultProps} updating={false} />);
    expect(screen.queryByText('Updating...')).toBeNull();
  });

  it('displays rating text when rating is provided', () => {
    render(<ManageRecipeSheet {...defaultProps} currentRating={3} />);
    expect(screen.getByText('3/5')).toBeTruthy();
  });

  it('does not show recipe name when not provided', () => {
    render(<ManageRecipeSheet {...defaultProps} recipeName={undefined} />);
    expect(screen.queryByText('Pasta Carbonara')).toBeNull();
  });

  // A close dismisses the keyboard, and the field's blur is what saves.
  it('saves the notes and a tag still being typed as their field loses focus, once', () => {
    render(<ManageRecipeSheet {...defaultProps} />);

    const notes = screen.getByLabelText(t('manageRecipe.notes'));
    fireEvent.changeText(notes, 'Less salt');
    expect(defaultProps.onUpdateNotes).not.toHaveBeenCalled();
    fireEvent(notes, 'blur', { nativeEvent: {} });
    expect(defaultProps.onUpdateNotes.mock.calls).toEqual([['Less salt']]);

    const tag = screen.getByPlaceholderText(t('manageRecipe.tagsPlaceholder'));
    fireEvent.changeText(tag, 'weeknight');
    fireEvent(tag, 'blur', { nativeEvent: {} });
    fireEvent(tag, 'blur', { nativeEvent: {} });
    expect(defaultProps.onUpdateTags.mock.calls).toEqual([[['weeknight']]]);
  });

  it('asks before it removes the recipe, and keeps it when declined', async () => {
    render(<ManageRecipeSheet {...defaultProps} />);

    fireEvent.press(
      screen.getByRole('button', { name: t('recipes.removeFromSaved') }),
    );

    const [title, , buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect(title).toBe(t('manageRecipe.removeTitle'));
    expect(buttons?.[0]).toEqual({ text: t('labels.cancel'), style: 'cancel' });
    expect(defaultProps.onRemove).not.toHaveBeenCalled();
    expect(defaultProps.onClose).not.toHaveBeenCalled();

    await act(async () => {
      buttons?.[1]?.onPress?.();
    });
    expect(defaultProps.onRemove).toHaveBeenCalledTimes(1);
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);

    // The sheet's fields lose focus as it closes, over a save already gone.
    const notes = screen.getByLabelText(t('manageRecipe.notes'));
    const tag = screen.getByPlaceholderText(t('manageRecipe.tagsPlaceholder'));
    fireEvent.changeText(notes, 'Less salt');
    fireEvent(notes, 'blur', { nativeEvent: {} });
    fireEvent.changeText(tag, 'weeknight');
    fireEvent(tag, 'blur', { nativeEvent: {} });
    expect(defaultProps.onUpdateNotes).not.toHaveBeenCalled();
    expect(defaultProps.onUpdateTags).not.toHaveBeenCalled();
  });
});
