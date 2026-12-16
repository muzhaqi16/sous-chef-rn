'use no memo';
import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  barTitle,
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { AccountDeletionEligibilityDocument } from '#operations/auth/user.generated';
import type { DeletionBlocker } from '#features/profile/domain/accountDeletion';
import { kitTestIDs } from '#components/testIDs';
import { DeleteAccountScreen } from '../DeleteAccountScreen';
import type { BaseInputProps } from '#components/molecules/BaseInput/BaseInput';
import type { LoadingProps } from '#components/molecules/Loading';

jest.mock('#services/errorService');
const { errorCopy } = jest.requireMock('#services/errorService');

jest.mock('#components/atoms/Icon', () => ({
  Icon: 'Icon',
}));

jest.mock('#components/molecules/BaseInput/BaseInput', () => ({
  BaseInput: ({ label, ...props }: BaseInputProps) => {
    const { View, Text, TextInput } = require('react-native');
    return (
      <View>
        {label ? <Text>{label}</Text> : null}
        <TextInput {...props} />
      </View>
    );
  },
}));
jest.mock('#components/molecules/Loading', () => {
  const { Text } = require('react-native');
  return {
    Loading: ({ message }: LoadingProps) => (
      <Text testID="loading">{message}</Text>
    ),
  };
});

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

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('DeleteAccountScreen - delete form', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  async function renderForm(placed?: { alone: boolean }) {
    const utils = openOn(deciding([]), placed);
    await drainTimers();
    expect(screen.getByText('Warning: This is permanent!')).toBeTruthy();
    return utils;
  }

  it('says what goes and asks for the word before deleting', async () => {
    await renderForm();
    expect(barTitle()).toBe('Delete Account');
    expect(screen.getByText('What will be deleted:')).toBeTruthy();
    expect(
      screen.getByText('Your profile and account information'),
    ).toBeTruthy();
    expect(
      screen.getByText('All your pantry items and inventory'),
    ).toBeTruthy();
    expect(screen.getByText('Your shopping lists')).toBeTruthy();
    expect(screen.getByPlaceholderText('Type DELETE')).toBeTruthy();
    expect(screen.getByText('Delete My Account Forever')).toBeTruthy();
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
    openOn(
      new EdgeServer().fails(
        AccountDeletionEligibilityDocument,
        new Error('Network error'),
      ),
    );
    await drainTimers();
    expect(screen.getByText('Unable to check account status')).toBeTruthy();
    expect(screen.queryByText('Network error')).toBeNull();
    expect(errorCopy).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Function),
      'An error occurred. Please try again.',
    );
    expect(screen.getByText('Something went wrong.')).toBeTruthy();
  });

  it('asks again on a retry after an error', async () => {
    const server = new EdgeServer().fails(
      AccountDeletionEligibilityDocument,
      new Error('Network error'),
    );
    openOn(server);
    await drainTimers();

    await userEvent.setup().press(screen.getByText('Retry'));
    await drainTimers();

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
    openOn(deciding(HOME_AND_LIST));
    await drainTimers();
    expect(screen.getByText('Cannot Delete Account')).toBeTruthy();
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
    openOn(deciding(HOME_AND_LIST));
    await drainTimers();
    expect(screen.getByText('Cannot Delete Account')).toBeTruthy();
    expect(screen.queryByText(HOME_SERVER_MESSAGE)).toBeNull();
    expect(screen.queryByText(LIST_SERVER_MESSAGE)).toBeNull();
    expect(screen.queryByText(/only owner|\(s\)/)).toBeNull();
  });

  it('states the blocker without a number when the server sends no count', async () => {
    // A count-free wording, never "and it still has 0 other members".
    openOn(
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
    await drainTimers();
    expect(screen.getByText('Cannot Delete Account')).toBeTruthy();
    expect(
      screen.getByText(
        'Nobody else owns "My Home", and it still has other members.',
      ),
    ).toBeTruthy();
  });

  it('gives an unclassified blocker its reason and no resolution steps', async () => {
    openOn(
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
    await drainTimers();
    expect(screen.getByText('Cannot Delete Account')).toBeTruthy();
    expect(
      screen.getByText(
        '"Thing" has to be resolved before your account can be deleted.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('To resolve:')).toBeNull();
    expect(screen.queryByText('Resolve "Thing" first.')).toBeNull();
  });

  it('shows Go Back button in blocked state', async () => {
    openOn(deciding(HOME_AND_LIST));
    await drainTimers();
    expect(screen.getByText('Go Back')).toBeTruthy();
  });
});
