'use no memo';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { AccountDeletionEligibilityDocument } from '#operations/auth/user.generated';
import type { DeletionBlocker } from '#features/profile/domain/accountDeletion';
import { kitTestIDs } from '#components/testIDs';
import { DeleteAccountScreen } from '../DeleteAccountScreen';

/** A server that answers whether the account may go: blocked by `blockers`. */
const deciding = (blockers: DeletionBlocker[]) =>
  new EdgeServer().answers(AccountDeletionEligibilityDocument, {
    accountDeletionEligibility: {
      __typename: 'AccountDeletionEligibility',
      canDelete: blockers.length === 0,
      blockers,
    },
  });

/**
 * The screen as Profile opens it, Profile beneath it; or `alone`, as its link
 * opens it, with only the screen the app starts on registered.
 */
const openOn = (server: EdgeServer, { alone = false } = {}) =>
  renderOnDevice(<DeleteAccountScreen />, {
    link: server.link,
    ...(alone ? { screens: { Home: standIn } } : { from: { name: 'Profile' } }),
  });

/** The screen over `server`, once its eligibility check has been answered. */
const openAnswered = async (server: EdgeServer) => {
  openOn(server);
  await server.answered(AccountDeletionEligibilityDocument);
};

// What the server's English says. The counts below are the same numbers, now
// delivered as fields — so the copy can state them in the reader's language.
const HOME_SERVER_MESSAGE =
  'You are the only owner of "My Home" which has 1 other member(s). Transfer ownership or remove members first.';
const LIST_SERVER_MESSAGE =
  'You are the only owner of "Weekly" which has 2 active collaborator(s). Transfer ownership or remove collaborators first.';

const HOME_AND_LIST: DeletionBlocker[] = [
  {
    type: 'HOME_OWNERSHIP',
    resourceId: 'home-1',
    resourceName: 'My Home',
    memberCount: 1,
    collaboratorCount: null,
  },
  {
    type: 'SHOPPING_LIST',
    resourceId: 'list-1',
    resourceName: 'Weekly',
    memberCount: null,
    collaboratorCount: 2,
  },
];

describe('DeleteAccountScreen - delete form', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function renderForm(placed?: { alone: boolean }) {
    const server = deciding([]);
    const utils = openOn(server, placed);
    await server.answered(AccountDeletionEligibilityDocument);
    expect(screen.getByText('Warning: This is permanent!')).toBeTruthy();
    return utils;
  }

  it('says what goes, what stays and asks for the word before deleting', async () => {
    await renderForm();
    expect(screen.getByText('What will be deleted:')).toBeTruthy();
    expect(
      screen.getByText('Your profile, settings and dietary profile'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Homes and shopping lists nobody else uses, with everything in them',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Your private recipes and personal meal plans'),
    ).toBeTruthy();
    expect(screen.getByText('What stays, without your name:')).toBeTruthy();
    expect(
      screen.getByText(
        'What you added to homes and lists other people still use',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('Recipes you published and your reviews'),
    ).toBeTruthy();
    expect(screen.getByText("• Deleted data can't be recovered")).toBeTruthy();
    expect(screen.getByPlaceholderText('Type DELETE')).toBeTruthy();
    expect(screen.getByText('Delete my account forever')).toBeTruthy();
    expect(screen.getByText('Cancel')).toBeTruthy();
  });

  // Over Profile the platform draws the back; opened alone by its link, the
  // screen draws its own, which leaves for the screen the app starts on.
  it('goes back from the header when its link opened it alone', async () => {
    const user = userEvent.setup();
    await renderForm({ alone: true });
    await user.press(screen.getByTestId(kitTestIDs.headerBackButton));
    expect(screen.getByText(standInText('Home'))).toBeVisible();
  });

  it('goes back when Cancel button is pressed', async () => {
    const user = userEvent.setup();
    await renderForm();
    await user.press(screen.getByText('Cancel'));
    expect(screen.getByText(standInText('Profile'))).toBeVisible();
  });
});

describe('DeleteAccountScreen - loading state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows loading state when checking eligibility', () => {
    openOn(deciding([]).holds(AccountDeletionEligibilityDocument));
    expect(screen.getByText('Checking account status...')).toBeTruthy();
  });
});

describe('DeleteAccountScreen - error state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows error state on eligibility check failure', async () => {
    await openAnswered(
      new EdgeServer().fails(
        AccountDeletionEligibilityDocument,
        new Error('Network error'),
      ),
    );
    expect(screen.getByText('Unable to check account status')).toBeTruthy();
    expect(screen.queryByText('Network error')).toBeNull();
    // A failure that never reached the server takes the screen's own copy.
    expect(
      screen.getByText('An error occurred. Please try again.'),
    ).toBeVisible();
  });

  it('asks again on a retry after an error', async () => {
    const server = new EdgeServer().fails(
      AccountDeletionEligibilityDocument,
      new Error('Network error'),
    );
    await openAnswered(server);

    await userEvent.setup().press(screen.getByText('Retry'));
    await server.answered(AccountDeletionEligibilityDocument, 2);

    expect(server.requestsFor(AccountDeletionEligibilityDocument)).toHaveLength(
      2,
    );
  });
});

describe('DeleteAccountScreen - blocked state', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('shows blocked state with blocker information', async () => {
    await openAnswered(deciding(HOME_AND_LIST));
    expect(screen.getByText('Cannot delete account')).toBeTruthy();
    expect(screen.getByText('My Home')).toBeTruthy();
    expect(
      screen.getByText(
        'Nobody else owns "My Home", and it still has 1 other member.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('• Transfer ownership to another member'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Nobody else owns the shopping list "Weekly", and it still has 2 collaborators.',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText('• Remove all collaborators from the list'),
    ).toBeTruthy();
  });

  it('renders no server message text', async () => {
    await openAnswered(deciding(HOME_AND_LIST));
    expect(screen.getByText('Cannot delete account')).toBeTruthy();
    expect(screen.queryByText(HOME_SERVER_MESSAGE)).toBeNull();
    expect(screen.queryByText(LIST_SERVER_MESSAGE)).toBeNull();
    expect(screen.queryByText(/only owner|\(s\)/)).toBeNull();
  });

  it('states the blocker without a number when the server sends no count', async () => {
    // A count-free wording, never "and it still has 0 other members".
    await openAnswered(
      deciding([
        {
          type: 'HOME_OWNERSHIP',
          resourceId: 'home-1',
          resourceName: 'My Home',
          memberCount: null,
          collaboratorCount: null,
        },
      ]),
    );
    expect(screen.getByText('Cannot delete account')).toBeTruthy();
    expect(
      screen.getByText(
        'Nobody else owns "My Home", and it still has other members.',
      ),
    ).toBeTruthy();
  });

  it('gives an unclassified blocker its reason and no resolution steps', async () => {
    await openAnswered(
      deciding([
        {
          type: 'OTHER',
          resourceId: 'thing-1',
          resourceName: 'Thing',
          memberCount: null,
          collaboratorCount: null,
        },
      ]),
    );
    expect(screen.getByText('Cannot delete account')).toBeTruthy();
    expect(
      screen.getByText(
        '"Thing" has to be resolved before your account can be deleted.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('To resolve:')).toBeNull();
    expect(screen.queryByText('Resolve "Thing" first.')).toBeNull();
  });

  it('shows Go Back button in blocked state', async () => {
    await openAnswered(deciding(HOME_AND_LIST));
    expect(screen.getByText('Go back')).toBeTruthy();
  });
});
