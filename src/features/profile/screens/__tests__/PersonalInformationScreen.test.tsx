import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { useStore } from '#store';
import { UpdateUserProfileDocument } from '#operations/auth/user.generated';
import { PersonalInformationScreen } from '../PersonalInformationScreen';

const PROFILE = {
  firstName: 'Ana',
  lastName: 'Lima',
  bornOn: '1990-04-02',
};

/** The screen over the signed-in person's profile. */
async function openInfo(server = new EdgeServer()) {
  renderOnDevice(<PersonalInformationScreen />, {
    seed: [anAccount({ profile: PROFILE })],
    link: server.link,
  });
  await act(async () => undefined);
  return server;
}

/** Types a field's new value in its sheet and saves it, as a person does. */
const editField = async (label: string, placeholder: string, typed: string) => {
  const user = userEvent.setup();
  await user.press(screen.getByText(label));
  const field = screen.getByPlaceholderText(placeholder);
  await user.clear(field);
  await user.type(field, typed);
  await user.press(screen.getByRole('button', { name: 'Save' }));
};

/** Picks an option in a choice row's sheet. */
const pickOption = async (label: string, option: string) => {
  const user = userEvent.setup();
  await user.press(screen.getByText(label));
  await user.press(screen.getByRole('button', { name: option }));
};

/** A server that keeps every profile write unanswered, as a slow one would. */
const saving = () => new EdgeServer().holds(UpdateUserProfileDocument);

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      isEmailVerified: true,
      isOnboarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
});

afterEach(() => {
  useStore.setState({ user: null });
});

describe('personal information', () => {
  it('shows the email, the names held and who sees the profile', async () => {
    await openInfo();

    expect(screen.getByText('cook@example.com')).toBeVisible();
    expect(screen.getByText('Ana')).toBeVisible();
    expect(
      screen.getByRole('button', { name: /^Profile Visibility, .*Private$/ }),
    ).toBeVisible();
  });

  it('shows no email and nobody to show the profile to without an account', async () => {
    renderOnDevice(<PersonalInformationScreen />, {
      seed: [
        anAccount({ id: 'device-1', profile: PROFILE }),
        aDeviceProfile({ id: 'device-1' }),
      ],
    });
    await act(async () => undefined);

    expect(screen.getByText('Ana')).toBeVisible();
    expect(screen.queryByText('Email')).toBeNull();
    expect(screen.queryByText('Profile Visibility')).toBeNull();
  });

  it.each([
    ['First Name', 'e.g. John', 'Annie', { firstName: 'Annie' }],
    ['Last Name', 'e.g. Doe', 'Silva', { lastName: 'Silva' }],
    ['Display Name', 'e.g. john_doe', 'chef_a', { displayName: 'chef_a' }],
    [
      'Bio',
      'Tell us about yourself...',
      'Cooks on Sundays',
      { bio: 'Cooks on Sundays' },
    ],
    ['Phone', 'e.g. +1 (555) 123-4567', '555 0100', { phone: '555 0100' }],
    [
      'Date of Birth',
      'e.g. 1990-01-15',
      '1985-06-01',
      { bornOn: '1985-06-01' },
    ],
  ])('saves %s as typed', async (label, placeholder, typed, sent) => {
    const server = await openInfo(saving());

    await editField(label, placeholder, typed);
    await server.receives(UpdateUserProfileDocument);

    expect(server.requestsFor(UpdateUserProfileDocument)).toMatchObject([
      { input: sent },
    ]);
  });

  it('clears the date of birth when its field is emptied', async () => {
    const server = await openInfo(saving());
    const user = userEvent.setup();

    await user.press(screen.getByText('Date of Birth'));
    await user.clear(screen.getByPlaceholderText('e.g. 1990-01-15'));
    await user.press(screen.getByRole('button', { name: 'Save' }));
    await server.receives(UpdateUserProfileDocument);

    expect(server.requestsFor(UpdateUserProfileDocument)).toMatchObject([
      { input: { bornOn: null } },
    ]);
  });

  it.each([
    ['Gender', 'Female', { gender: 'female' }],
    ['Profile Visibility', 'Members', { profileVisibility: 'FRIENDS' }],
  ])('saves %s as picked', async (label, option, sent) => {
    const server = await openInfo(saving());

    await pickOption(label, option);
    await server.receives(UpdateUserProfileDocument);

    expect(server.requestsFor(UpdateUserProfileDocument)).toMatchObject([
      { input: sent },
    ]);
  });

  it('ends on the name the server stored', async () => {
    const stored = { ...PROFILE, firstName: 'Annie' };
    const server = await openInfo(
      new EdgeServer().answers(UpdateUserProfileDocument, {
        updateProfile: {
          __typename: 'UpdateProfilePayload',
          userProfile: {
            ...stored,
            user: { id: 'user-1', profile: stored },
          },
        },
      }),
    );

    await editField('First Name', 'e.g. John', '  Annie ');
    await server.answered(UpdateUserProfileDocument);

    expect(
      screen.getByRole('button', { name: 'First Name, Annie' }),
    ).toBeVisible();
  });
});
