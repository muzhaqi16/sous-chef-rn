import React from 'react';
import { act, screen } from '@testing-library/react-native';
import { feedEngine } from '#apollo/feed/feedEngine';
import {
  inputOf,
  recordMock,
  renderWithApollo,
  seedAccount,
} from '#/test-utils/apolloMockProvider';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { heldAccountRow } from '#entities/user/accountRow';
import type { AccountFields } from '#entities/user/accountRows.generated';
import { operationLog } from '#/test-utils/operationLog';
import { isRecord } from '#utils/isRecord';
import { useStore } from '#store';
import { ProfileVisibility } from '#graphql/generated/schemaTypes';
import { UpdateUserProfileDocument } from '#operations/auth/user.generated';
import { SettingsSection } from '#components/organisms/SettingsSection';
import { SubScreen } from '#components/templates/SubScreen';
import { PersonalInformationScreen } from '../PersonalInformationScreen';

jest.mock('#hooks/navigation/useAppNavigation');

const ME = 'user-1';

let log = operationLog();

type Profile = NonNullable<AccountFields['profile']>;

const PROFILE: Profile = {
  __typename: 'UserProfile',
  id: 'profile-1',
  firstName: 'Ana',
  lastName: 'Lima',
  displayName: null,
  bio: null,
  avatar: null,
  phone: null,
  dateOfBirth: '1990-04-02',
  gender: null,
  profileVisibility: ProfileVisibility.Private,
};

async function openInfo({
  answers = [],
}: { answers?: ReturnType<typeof recordMock>[] } = {}) {
  seedAccount({ id: ME, profile: PROFILE });
  renderWithApollo(<PersonalInformationScreen />, {
    links: [log.link],
    operationMocks: answers.map(each => each.mock),
  });
  await act(async () => undefined);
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

const updated = () => recordMock(UpdateUserProfileDocument, { held: true });

afterEach(() => {
  dropReplicaForSeeds();
});

beforeEach(() => {
  jest.clearAllMocks();
  openReplicaForSeeds();
  log = operationLog();
  useStore.setState({
    user: {
      id: ME,
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
    isOnline: true,
    apiReachable: true,
  });
});

describe('personal information', () => {
  it('shows the email, the names held and who sees the profile', async () => {
    await openInfo();

    expect(row('email').value).toBe('cook@example.com');
    expect(row('firstName').value).toBe('Ana');
    expect(row('profileVisibility').value).toBe(ProfileVisibility.Private);
  });

  it.each([
    ['firstName', 'Annie', { firstName: 'Annie' }],
    ['lastName', 'Silva', { lastName: 'Silva' }],
    ['displayName', 'Chef A', { displayName: 'Chef A' }],
    ['bio', 'Cooks on Sundays', { bio: 'Cooks on Sundays' }],
    ['phone', '555 0100', { phone: '555 0100' }],
    ['gender', 'female', { gender: 'female' }],
    ['dateOfBirth', '', { dateOfBirth: null }],
    [
      'profileVisibility',
      ProfileVisibility.Friends,
      { profileVisibility: ProfileVisibility.Friends },
    ],
  ])('saves %s as edited', async (key, value, sent) => {
    const update = updated();
    await openInfo({ answers: [update] });

    await saveRow(key, value);
    await log.requested(UpdateUserProfileDocument);

    expect(inputOf(update.fired[0] ?? {})).toMatchObject(sent);
  });

  it('ends on the name the server stored', async () => {
    const stored = { ...PROFILE, firstName: 'Annie' };
    const update = recordMock(UpdateUserProfileDocument, {
      data: {
        updateProfile: {
          __typename: 'UpdateProfilePayload',
          userProfile: { ...stored, user: { id: ME, profile: stored } },
        },
      },
    });
    await openInfo({ answers: [update] });

    await saveRow('firstName', '  Annie ');
    await log.landed(UpdateUserProfileDocument);
    await act(async () => undefined);

    expect(heldAccountRow(ME)?.profile?.firstName).toBe('Annie');
  });

  it('sends no visibility it does not know', async () => {
    const update = updated();
    await openInfo({ answers: [update] });

    await saveRow('profileVisibility', 'EVERYONE');

    expect(update.fired).toEqual([]);
  });

  it("catches the account's feed up on a pull", async () => {
    const catchUp = jest.spyOn(feedEngine, 'catchUp').mockReturnValue();
    await openInfo();

    await act(async () => {
      screen.UNSAFE_getByType(SubScreen).props.refresh.onRefresh();
    });

    expect(catchUp).toHaveBeenCalled();
  });
});
