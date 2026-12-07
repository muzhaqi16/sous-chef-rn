import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { isRecord } from '#utils/isRecord';
import { useStore } from '#store';
import { UpdateUserProfileDocument } from '#operations/auth/user.generated';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { PersonalInformationScreen } from '../PersonalInformationScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const PROFILE = {
  firstName: 'Ana',
  lastName: 'Lima',
  dateOfBirth: '1990-04-02',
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

/** A row the sections render, by its key, as the section is handed it. */
const row = (key: string) => {
  const items: unknown[] = screen
    .UNSAFE_getAllByType(SettingsSection)
    .flatMap(section => section.props.items);
  const found = items.find(item => isRecord(item) && item.key === key);
  if (!isRecord(found)) throw new Error(`no row ${key}`);
  return found;
};

/** Saves a value through a row's own editor, as its save would. */
const saveRow = async (key: string, value: string) => {
  const onSave = row(key).onSave;
  if (typeof onSave !== 'function') throw new Error(`row ${key} saves nothing`);
  await act(async () => {
    onSave(value);
  });
};

/** A server that keeps every profile write unanswered, as a slow one would. */
const saving = () => new EdgeServer().holds(UpdateUserProfileDocument);

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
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

    expect(row('email').value).toBe('cook@example.com');
    expect(row('firstName').value).toBe('Ana');
    expect(row('profileVisibility').value).toBe('PRIVATE');
  });

  it.each([
    ['firstName', 'Annie', { firstName: 'Annie' }],
    ['lastName', 'Silva', { lastName: 'Silva' }],
    ['displayName', 'Chef A', { displayName: 'Chef A' }],
    ['bio', 'Cooks on Sundays', { bio: 'Cooks on Sundays' }],
    ['phone', '555 0100', { phone: '555 0100' }],
    ['gender', 'female', { gender: 'female' }],
    ['dateOfBirth', '', { dateOfBirth: null }],
    ['profileVisibility', 'FRIENDS', { profileVisibility: 'FRIENDS' }],
  ])('saves %s as edited', async (key, value, sent) => {
    const server = await openInfo(saving());

    await saveRow(key, value);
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

    await saveRow('firstName', '  Annie ');
    await server.answered(UpdateUserProfileDocument);

    expect(row('firstName').value).toBe('Annie');
  });

  it('sends no visibility it does not know', async () => {
    const server = await openInfo(saving());

    await saveRow('profileVisibility', 'EVERYONE');

    expect(server.requestsFor(UpdateUserProfileDocument)).toEqual([]);
  });
});
