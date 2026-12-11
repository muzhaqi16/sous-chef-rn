'use no memo';
import type { ListCollaborator } from '#entities/shoppingList/domain/collaborator';
import React from 'react';
import { screen, fireEvent } from '@testing-library/react-native';
import CollaboratorPermissionsBottomSheet from '#features/shoppingList/components/CollaboratorPermissionsBottomSheet';
import { UpdateCollaboratorPermissionsDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

const makeCollaborator = (): ListCollaborator => ({
  id: 'c-1',
  collaboratorId: 'collab-1',
  email: 'test@example.com',
  role: 'EDITOR',
  status: 'ACTIVE',
  canEdit: true,
  canAddItems: true,
  canRemoveItems: true,
  canEditItems: true,
  canMarkPurchased: true,
  canInviteOthers: false,
  invitedAt: '2024-01-01T00:00:00Z',
  collaborator: null,
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('CollaboratorPermissionsBottomSheet', () => {
  const defaultProps = {
    shoppingListId: 'list-1',
    collaborator: null,
    onDismiss: jest.fn(),
    onSuccess: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows nothing with no collaborator to edit', () => {
    renderOnDevice(<CollaboratorPermissionsBottomSheet {...defaultProps} />);
    expect(screen.queryByText('test@example.com')).toBeNull();
  });

  it('opens and shows collaborator email after calling open', () => {
    renderOnDevice(
      <CollaboratorPermissionsBottomSheet
        {...defaultProps}
        collaborator={makeCollaborator()}
      />,
    );
    expect(screen.getByText('test@example.com')).toBeTruthy();
  });

  it('renders role options after opening', () => {
    renderOnDevice(
      <CollaboratorPermissionsBottomSheet
        {...defaultProps}
        collaborator={makeCollaborator()}
      />,
    );
    expect(screen.getByText('Viewer')).toBeTruthy();
    expect(screen.getByText('Shopper')).toBeTruthy();
    expect(screen.getByText('Editor')).toBeTruthy();
  });

  it('offers Update and close in the header', () => {
    renderOnDevice(
      <CollaboratorPermissionsBottomSheet
        {...defaultProps}
        collaborator={makeCollaborator()}
      />,
    );
    expect(screen.getByLabelText('Update')).toBeTruthy();
    expect(screen.getByLabelText('Close')).toBeTruthy();
  });

  it('renders the granular permission toggles after opening', () => {
    renderOnDevice(
      <CollaboratorPermissionsBottomSheet
        {...defaultProps}
        collaborator={makeCollaborator()}
      />,
    );
    expect(screen.getByText('Custom Permissions')).toBeTruthy();
    expect(screen.getByText('Can add items')).toBeTruthy();
    expect(screen.getByText('Can mark purchased')).toBeTruthy();
  });

  it('fires the permissions mutation when a toggle changes', async () => {
    const server = new EdgeServer().holds(
      UpdateCollaboratorPermissionsDocument,
    );
    renderOnDevice(
      <CollaboratorPermissionsBottomSheet
        {...defaultProps}
        collaborator={makeCollaborator()}
      />,
      { link: server.link },
    );
    const switches = screen.getAllByRole('switch');
    fireEvent(switches[0]!, 'valueChange', false);
    await drainTimers();
    expect(
      server.requestsFor(UpdateCollaboratorPermissionsDocument),
    ).toHaveLength(1);
    // The answer is held: the switch flips before the mutation resolves.
    expect(switches[0]!.props.value).toBe(false);
  });
});
