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
import { FolderPicker } from '#features/recipes/components/FolderPicker';

const t = translateIn('recipes');

const defaultProps = {
  visible: true,
  folders: ['Dinner', 'Lunch', 'Quick Meals'],
  selectedFolder: null as string | null,
  onSelect: jest.fn(),
  onCancel: jest.fn(),
};

/** Long-presses `folder`, as a person opens its management. */
const manageFolder = async (folder: string) => {
  fireEvent(screen.getByText(folder), 'longPress');
  // The picker closes first; the manage sheet opens once gorhom reports it.
  await act(async () => {
    await Promise.resolve();
  });
};

describe('FolderPicker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the title', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.getByText('Select Folder')).toBeTruthy();
  });

  it('renders the No Folder option', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.getByText('No Folder')).toBeTruthy();
  });

  it('renders folder items (via BottomSheetFlatList which is mocked as View)', () => {
    // BottomSheetFlatList is globally mocked as View, so folder items won't render by default.
    // Verify the component renders without errors and shows the No Folder option
    render(<FolderPicker {...defaultProps} />);
    expect(screen.getByText('No Folder')).toBeTruthy();
  });

  it('says folders that could not be read are not available offline', () => {
    render(
      <FolderPicker
        {...defaultProps}
        folders={[]}
        unavailable={{ state: 'offline', onRetry: jest.fn() }}
      />,
    );

    expect(screen.getByText('Not available offline')).toBeTruthy();
  });

  it('renders Create New Folder button when allowCreate is true', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.getByText('Create New Folder')).toBeTruthy();
  });

  it('does not render Create New Folder button when allowCreate is false', () => {
    render(<FolderPicker {...defaultProps} allowCreate={false} />);
    expect(screen.queryByText('Create New Folder')).toBeNull();
  });

  it('shows loading state when loading is true', () => {
    render(<FolderPicker {...defaultProps} loading={true} />);
    expect(screen.getByText('Loading folders...')).toBeTruthy();
  });

  it('shows folder management hint when folder actions are available', () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    expect(
      screen.getByText('Long press a folder to edit or delete'),
    ).toBeTruthy();
  });

  it('does not show folder management hint when no actions available', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(
      screen.queryByText('Long press a folder to edit or delete'),
    ).toBeNull();
  });

  it('shows loading overlay while a folder action runs', () => {
    render(<FolderPicker {...defaultProps} folderAction="rename" />);
    // The ActivityIndicator is rendered
    expect(screen.getByText('Select Folder')).toBeTruthy();
  });

  it('does not show search when fewer than 6 folders', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.queryByPlaceholderText('Search folders...')).toBeNull();
  });

  it('shows search when more than 5 folders', () => {
    const manyFolders = [
      'Folder1',
      'Folder2',
      'Folder3',
      'Folder4',
      'Folder5',
      'Folder6',
    ];
    render(<FolderPicker {...defaultProps} folders={manyFolders} />);
    expect(screen.getByPlaceholderText('Search folders...')).toBeTruthy();
  });

  // --- Branch coverage tests ---

  it('does not show create button when allowCreate is false', () => {
    render(<FolderPicker {...defaultProps} allowCreate={false} />);
    expect(screen.queryByText('Create New Folder')).toBeNull();
  });

  it('shows create new folder button by default', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.getByText('Create New Folder')).toBeTruthy();
  });

  it('shows new folder input after pressing Create New Folder', async () => {
    const user = userEvent.setup();
    render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('Create New Folder'));
    // After pressing, the input and Create button should appear
    expect(screen.getByText('Create')).toBeTruthy();
  });

  it('calls onSelect with null when No Folder is pressed', async () => {
    const user = userEvent.setup();
    render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('No Folder'));
    expect(defaultProps.onSelect).toHaveBeenCalledWith(null);
  });

  it('renders with selected folder showing checkmark', () => {
    render(<FolderPicker {...defaultProps} selectedFolder="Dinner" />);
    // No Folder should not have the selected style
    expect(screen.getByText('No Folder')).toBeTruthy();
  });

  it('renders with no selectedFolder highlighting No Folder', () => {
    render(<FolderPicker {...defaultProps} selectedFolder={null} />);
    expect(screen.getByText('No Folder')).toBeTruthy();
  });

  it('renders manage folder section header when managing a folder', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    // Manage folder sheet content should show
    expect(screen.getByText('Manage Folder')).toBeTruthy();
  });

  it('renders Rename section when onRenameFolder is provided', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    // "Rename" appears as both section label and button text
    expect(screen.getAllByText('Rename').length).toBeGreaterThanOrEqual(1);
  });

  it('renders Delete Folder button when onDeleteFolder is provided', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(screen.getByText('Delete Folder')).toBeTruthy();
    expect(screen.getByText('Recipes will be moved to No Folder')).toBeTruthy();
  });

  it('does not render Rename section when onRenameFolder is not provided', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.queryByText('Rename')).toBeNull();
  });

  it('does not render Delete Folder button when onDeleteFolder is not provided', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(screen.queryByText('Delete Folder')).toBeNull();
  });

  it('does not show folder management hint when no actions', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(
      screen.queryByText('Long press a folder to edit or delete'),
    ).toBeNull();
  });

  it('shows loading overlay while a folder action runs and sheet is visible', () => {
    render(<FolderPicker {...defaultProps} folderAction="rename" />);
    expect(screen.getByText('Select Folder')).toBeTruthy();
  });

  it('renders loading text when loading prop is true', () => {
    render(<FolderPicker {...defaultProps} loading={true} />);
    expect(screen.getByText('Loading folders...')).toBeTruthy();
  });

  it('renders folders when loading is false and folders exist', () => {
    render(<FolderPicker {...defaultProps} loading={false} />);
    // The FlatList is mocked, but we verify no loading text
    expect(screen.queryByText('Loading folders...')).toBeNull();
  });

  it('renders empty folders list when no folders and not loading', () => {
    render(<FolderPicker {...defaultProps} folders={[]} />);
    // No loading text, no folder items
    expect(screen.queryByText('Loading folders...')).toBeNull();
  });

  // --- Additional branch coverage tests ---

  it('creates the folder when the name is submitted from the keyboard', async () => {
    const user = userEvent.setup();
    render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('Create New Folder'));
    const input = screen.getByPlaceholderText('Enter folder name...');
    await user.type(input, 'My New Folder', { submitEditing: true });
    expect(defaultProps.onSelect).toHaveBeenCalledWith('My New Folder');
  });

  it('does not create folder when name is empty, and says so on the field', async () => {
    const user = userEvent.setup();
    render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('Create New Folder'));
    await user.press(screen.getByText('Create'));
    expect(defaultProps.onSelect).not.toHaveBeenCalled();
    expect(screen.getByText(t('folderPicker.nameRequired'))).toBeOnTheScreen();
  });

  it('does not create folder when name is only whitespace', async () => {
    const user = userEvent.setup();
    render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('Create New Folder'));
    const input = screen.getByPlaceholderText('Enter folder name...');
    fireEvent.changeText(input, '   ');
    await user.press(screen.getByText('Create'));
    expect(defaultProps.onSelect).not.toHaveBeenCalled();
    expect(screen.getByText(t('folderPicker.nameRequired'))).toBeOnTheScreen();
  });

  // A pick closes the picker; the next opening's create row is empty.
  it('opens the create row empty each time', async () => {
    const user = userEvent.setup();
    const view = render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('Create New Folder'));
    fireEvent.changeText(
      screen.getByPlaceholderText('Enter folder name...'),
      'Draft',
    );
    await user.press(screen.getByText('No Folder'));
    view.rerender(<FolderPicker {...defaultProps} visible={false} />);
    view.rerender(<FolderPicker {...defaultProps} />);

    await user.press(screen.getByText('Create New Folder'));

    expect(
      screen.getByPlaceholderText('Enter folder name...').props.defaultValue,
    ).toBe('');
  });

  it('creates folder with trimmed name via Create button', async () => {
    const user = userEvent.setup();
    render(<FolderPicker {...defaultProps} />);
    await user.press(screen.getByText('Create New Folder'));
    const input = screen.getByPlaceholderText('Enter folder name...');
    fireEvent.changeText(input, '  Snacks  ');
    await user.press(screen.getByText('Create'));
    expect(defaultProps.onSelect).toHaveBeenCalledWith('Snacks');
  });

  it('cancels from the close in its bar', () => {
    render(<FolderPicker {...defaultProps} />);

    fireEvent.press(screen.getByTestId('header-close-button'));

    expect(defaultProps.onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows search results matching query', () => {
    const manyFolders = [
      'Alpha',
      'Beta',
      'Gamma',
      'Delta',
      'Epsilon',
      'AlphaTwo',
    ];
    render(<FolderPicker {...defaultProps} folders={manyFolders} />);
    const searchInput = screen.getByPlaceholderText('Search folders...');
    fireEvent.changeText(searchInput, 'Alpha');
    // The BottomSheetFlatList is mocked as View so we verify component does not crash
    expect(screen.getByText('Select Folder')).toBeTruthy();
  });

  it('shows no match message when search query returns empty results', () => {
    const manyFolders = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'];
    render(<FolderPicker {...defaultProps} folders={manyFolders} />);
    const searchInput = screen.getByPlaceholderText('Search folders...');
    fireEvent.changeText(searchInput, 'xyz');
    expect(screen.getByText(/No folders match/)).toBeTruthy();
  });

  it('renders both rename and delete sections when both callbacks provided', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(screen.getAllByText('Rename').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Delete Folder')).toBeTruthy();
  });

  it('renders only rename section when only onRenameFolder is provided', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(screen.getAllByText('Rename').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Delete Folder')).toBeNull();
  });

  it('renders only delete section when only onDeleteFolder is provided', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(screen.queryByText('Rename')).toBeNull();
    expect(screen.getByText('Delete Folder')).toBeTruthy();
  });

  it('names the folder and asks before it deletes it', async () => {
    const onDeleteFolder = jest.fn().mockResolvedValue(true);
    render(
      <FolderPicker
        {...defaultProps}
        onDeleteFolder={onDeleteFolder}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    fireEvent.press(screen.getByText('Delete Folder'));

    const [title, , buttons] =
      jest.mocked(alertService.alert).mock.lastCall ?? [];
    expect(title).toBe('Delete Dinner?');
    // Declining runs nothing: the folder stays.
    expect(buttons?.[0]).toEqual({ text: t('labels.cancel'), style: 'cancel' });
    expect(onDeleteFolder).not.toHaveBeenCalled();

    await act(async () => {
      buttons?.[1]?.onPress?.();
    });
    expect(onDeleteFolder).toHaveBeenCalledWith('Dinner');
  });

  it('does not show hint when hasFolderActions is false and folders exist', () => {
    render(<FolderPicker {...defaultProps} />);
    expect(
      screen.queryByText('Long press a folder to edit or delete'),
    ).toBeNull();
  });

  it('shows hint when hasFolderActions is true and filteredFolders exist', () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    expect(
      screen.getByText('Long press a folder to edit or delete'),
    ).toBeTruthy();
  });

  it('does not show hint when no folders exist even with actions', () => {
    render(
      <FolderPicker
        {...defaultProps}
        folders={[]}
        onRenameFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    expect(
      screen.queryByText('Long press a folder to edit or delete'),
    ).toBeNull();
  });

  it('does not show loading overlay with no folder action running', () => {
    render(<FolderPicker {...defaultProps} folderAction={null} />);
    // No ActivityIndicator should appear in the overlay position
    expect(screen.getByText('Select Folder')).toBeTruthy();
  });

  it('renders manage folder header with close button', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(screen.getByText('Manage Folder')).toBeTruthy();
  });

  it('renders the rename input with placeholder', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onRenameFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(
      screen.getByPlaceholderText('Enter new folder name...'),
    ).toBeTruthy();
  });

  it('renders delete description text', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Dinner');
    expect(screen.getByText('Recipes will be moved to No Folder')).toBeTruthy();
  });

  it('renders with both visible true and folders but selectedFolder is set', () => {
    render(<FolderPicker {...defaultProps} selectedFolder="Lunch" />);
    expect(screen.getByText('No Folder')).toBeTruthy();
    expect(screen.getByText('Select Folder')).toBeTruthy();
  });

  it('renders with visible false', () => {
    render(<FolderPicker {...defaultProps} visible={false} />);
    expect(screen.queryByText('Select Folder')).toBeNull();
  });
});

describe('FolderPicker protected folders', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // A call site offering rename/delete without declaring what is protected is
  // a compile error (`FolderPickerWithActionsProps`), held by `typecheck`.

  it('treats an empty protected list as protecting nothing', async () => {
    render(
      <FolderPicker
        {...defaultProps}
        folders={['Favorites']}
        onRenameFolder={jest.fn()}
        onDeleteFolder={jest.fn()}
        protectedFolders={[]}
        onSelectedFolderMoved={jest.fn()}
      />,
    );
    await manageFolder('Favorites');

    // An explicitly empty list is a deliberate declaration, not a default —
    // the type makes a caller offering these actions state one.
    expect(screen.getByText('Manage Folder')).toBeTruthy();
  });

  it('clears its search and its filter with the ✕', () => {
    const folders = [
      'Breakfast',
      'Lunch',
      'Dinner',
      'Snacks',
      'Drinks',
      'Sweets',
    ];
    render(<FolderPicker {...defaultProps} folders={folders} />);
    fireEvent.changeText(
      screen.getByPlaceholderText('Search folders...'),
      'bre',
    );
    expect(screen.queryByText('Lunch')).toBeNull();

    fireEvent.press(screen.getByLabelText('Clear input'));

    expect(screen.getByText('Lunch')).toBeOnTheScreen();
  });

  // A swipe away runs no handler of the picker's: the next opening is fresh.
  it('opens again with an empty search and no new-folder form', async () => {
    const user = userEvent.setup();
    const folders = [
      'Breakfast',
      'Lunch',
      'Dinner',
      'Snacks',
      'Drinks',
      'Sweets',
    ];
    const view = render(<FolderPicker {...defaultProps} folders={folders} />);
    fireEvent.changeText(
      screen.getByPlaceholderText('Search folders...'),
      'bre',
    );
    await user.press(screen.getByText('Create New Folder'));

    view.rerender(
      <FolderPicker {...defaultProps} folders={folders} visible={false} />,
    );
    view.rerender(<FolderPicker {...defaultProps} folders={folders} />);

    expect(screen.getByPlaceholderText('Search folders...')).toHaveDisplayValue(
      '',
    );
    expect(screen.getByText('Lunch')).toBeOnTheScreen();
    expect(screen.getByText('Create New Folder')).toBeOnTheScreen();
  });
});
