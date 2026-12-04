import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import {
  landListSeed,
  recordMock,
  renderWithApollo,
} from '#/test-utils/apolloMockProvider';
import { holdHomes } from '#/test-utils/fixtures/homeRows';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { HomeCard } from '../HomeCard';
import { HomeInviteSurfaceDocument } from '../useHomeInviteSurface.generated';
import { MembershipRole } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';

jest.mock('#components/atoms/Icon', () => ({
  Icon: 'Icon',
}));

jest.mock('#constants/animations', () => ({}));

jest.mock('../MembersList', () => {
  const { View, Text, Pressable } = require('react-native');
  return {
    MembersList: ({
      members,
      onInvite,
    }: React.ComponentProps<typeof import('../MembersList').MembersList>) => (
      <View testID="members-list">
        {members.map(m => (
          <Text key={m.id}>{m.displayName || m.id}</Text>
        ))}
        {onInvite ? (
          <Pressable onPress={onInvite} testID="invite-btn">
            <Text>Invite</Text>
          </Pressable>
        ) : null}
      </View>
    ),
  };
});

holdListsInReplica();

const member = (
  id: string,
  userId: string,
  name: string,
  role: MembershipRole,
) => ({
  __typename: 'Membership',
  id,
  version: 1,
  homeId: 'home-1',
  userId,
  displayName: name,
  role,
  user: { __typename: 'User', id: userId, displayName: name },
});

/** The home as the feed holds it, with one pantry and the first `memberCount` of Alice and Bob. */
function holdHome(memberCount: number) {
  holdHomes(
    [{ id: 'home-1', name: 'My Kitchen', pantries: ['pantry-1'] }],
    'u1',
  );
  landListSeed(
    [
      member('member-home-1', 'u1', 'Alice', MembershipRole.Admin),
      member('m2', 'u2', 'Bob', MembershipRole.Member),
    ].slice(0, memberCount),
  );
}

function renderCard(
  props: Partial<React.ComponentProps<typeof HomeCard>>,
  memberCount = 2,
) {
  holdHome(memberCount);
  return renderWithApollo(
    <HomeCard
      homeId="home-1"
      isDefault={false}
      isCurrent
      canInvite
      onPress={props.onPress ?? jest.fn()}
      onSetDefault={props.onSetDefault ?? jest.fn()}
      onInvite={props.onInvite ?? jest.fn()}
      {...props}
    />,
    {
      operationMocks: [
        recordMock(HomeInviteSurfaceDocument, { held: true }).mock,
      ],
    },
  );
}

describe('HomeCard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders home name', () => {
    renderCard({});
    expect(screen.getByText('My Kitchen')).toBeTruthy();
  });

  it('renders member and pantry counts', () => {
    renderCard({});
    expect(screen.getByText(/2 members/)).toBeTruthy();
    expect(screen.getByText(/1 pantry/)).toBeTruthy();
  });

  it('renders "Default" badge when isDefault is true', () => {
    renderCard({ isDefault: true });
    expect(screen.getByText('Default')).toBeTruthy();
  });

  it('does not render "Default" badge when isDefault is false', () => {
    renderCard({ isDefault: false });
    expect(screen.queryByText('Default')).toBeNull();
  });

  // Where the badge sits on the default home, another home offers the star.
  it('offers a star to make another home the default, without text', async () => {
    const onSetDefault = jest.fn();
    const user = userEvent.setup();
    renderCard({ onSetDefault });

    await user.press(screen.getByLabelText(t('labels.setDefault')));

    expect(onSetDefault).toHaveBeenCalledWith('home-1');
    expect(screen.queryByText(t('labels.setDefault'))).toBeNull();
  });

  it('offers no star on the default home', () => {
    renderCard({ isDefault: true });
    expect(screen.queryByLabelText(t('labels.setDefault'))).toBeNull();
  });

  it('offers the switch back on a default home this device is not on', async () => {
    const onSetDefault = jest.fn();
    renderCard({ isDefault: true, isCurrent: false, onSetDefault });

    expect(screen.queryByText(t('homeManagement.cardDefault'))).toBeNull();
    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.setDefault')));
    expect(onSetDefault).toHaveBeenCalledWith('home-1');
  });

  it('calls onInvite with home id', async () => {
    const onInvite = jest.fn();
    const user = userEvent.setup();
    renderCard({ onInvite });
    await user.press(screen.getByTestId('invite-btn'));
    expect(onInvite).toHaveBeenCalledWith('home-1');
  });

  it('offers no invite to whoever may not', () => {
    renderCard({ canInvite: false });
    expect(screen.queryByTestId('invite-btn')).toBeNull();
  });

  it('renders members list', () => {
    renderCard({});
    expect(screen.getByTestId('members-list')).toBeTruthy();
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
  });

  it('uses singular "member" for single member', () => {
    renderCard({}, 1);
    expect(screen.getByText(/1 member/)).toBeTruthy();
  });
});
