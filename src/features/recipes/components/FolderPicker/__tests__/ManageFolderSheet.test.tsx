import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { ManageFolderSheet } from '../ManageFolderSheet';

const t = translateIn('recipes');

const renderSheet = (
  overrides: Partial<React.ComponentProps<typeof ManageFolderSheet>> = {},
) => {
  return render(
    <ManageFolderSheet
      visible
      onDismiss={jest.fn()}
      managingFolder="Dinner"
      otherFolders={['Breakfast']}
      onRenameConfirm={jest.fn()}
      onDeleteConfirm={jest.fn()}
      onClose={jest.fn()}
      folderAction={null}
      canRename
      canDelete
      {...overrides}
    />,
  );
};

const renameTo = async (name: string) => {
  const field = screen.getByPlaceholderText(
    t('folderPicker.renamePlaceholder'),
  );
  fireEvent.changeText(field, name);
  fireEvent(field, 'submitEditing');
  // The form's validation resolves without a timer.
  await act(async () => undefined);
};

describe('ManageFolderSheet rename', () => {
  it('says on the field that a name is needed, and renames nothing', async () => {
    const onRenameConfirm = jest.fn();
    renderSheet({ onRenameConfirm });

    await renameTo('   ');

    expect(screen.getByText(t('folderPicker.nameRequired'))).toBeTruthy();
    expect(
      screen.getByPlaceholderText(t('folderPicker.renamePlaceholder')),
    ).toHaveProp(
      'accessibilityLabel',
      `${t('labels.rename')}, ${t('a11y.fieldError', {
        error: t('folderPicker.nameRequired'),
      })}`,
    );
    expect(onRenameConfirm).not.toHaveBeenCalled();
  });

  it('says on the field that another folder has the name', async () => {
    const onRenameConfirm = jest.fn();
    renderSheet({ onRenameConfirm });

    await renameTo('Breakfast');

    expect(
      screen.getByText(t('folderPicker.duplicate', { name: 'Breakfast' })),
    ).toBeTruthy();
    expect(onRenameConfirm).not.toHaveBeenCalled();
  });

  it('renames to the trimmed name', async () => {
    const onRenameConfirm = jest.fn();
    renderSheet({ onRenameConfirm });

    await renameTo('  Weeknight  ');

    expect(onRenameConfirm).toHaveBeenCalledWith('Weeknight');
  });

  // The running control shows a spinner in place of its word.
  it.each([
    ['rename', 1],
    ['delete', 2],
  ] as const)(
    'waits on the control of a %s running, and holds the other',
    (folderAction, renameWords) => {
      renderSheet({ folderAction });

      expect(screen.getAllByText(t('labels.rename'))).toHaveLength(renameWords);
      expect(
        screen.getByRole('button', { name: t('folderPicker.deleteFolder') }),
      ).toBeDisabled();
      expect(
        screen.getByPlaceholderText(t('folderPicker.renamePlaceholder')),
      ).toBeDisabled();
    },
  );
});
