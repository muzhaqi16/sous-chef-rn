import React from 'react';
import type { ViewProps } from 'react-native';
import { render, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { ManageRecipeSheet } from '#features/recipes/components/modals/ManageRecipeSheet/ManageRecipeSheet';

jest.mock('#components/atoms/BottomSheetKeyboardAwareScrollView', () => {
  const RN = require('react-native');
  return {
    BottomSheetKeyboardAwareScrollView: (props: ViewProps) =>
      require('react').createElement(RN.View, props),
  };
});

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
    expect(screen.getByText('Manage Recipe')).toBeTruthy();
  });

  it('displays the recipe name', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Pasta Carbonara')).toBeTruthy();
  });

  it('renders Your Rating section', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Your Rating')).toBeTruthy();
  });

  it('renders Folder section with options', () => {
    render(<ManageRecipeSheet {...defaultProps} />);
    expect(screen.getByText('Folder')).toBeTruthy();
    expect(screen.getByText('No Folder')).toBeTruthy();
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
    expect(screen.getByText('Create New Folder')).toBeTruthy();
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
});
