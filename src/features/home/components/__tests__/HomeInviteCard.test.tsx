import React from 'react';
import { screen } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import type { HomeInvite, InviteStatus } from '#entities/home/domain/home';
import { t } from '#i18n';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { HomeInviteCard } from '../HomeInviteCard';

const anInvite = (status: InviteStatus): HomeInvite => ({
  id: 'invite-1',
  email: 'sam@example.com',
  recipientName: 'Sam',
  status,
  inviterId: null,
});

const renderCard = (status: InviteStatus, canRevoke: boolean) =>
  renderOnDevice(
    <HomeInviteCard
      invite={anInvite(status)}
      displayName="Sam"
      canRevoke={canRevoke}
      onRevoke={jest.fn()}
    />,
  );

describe('HomeInviteCard', () => {
  it('names the invitee and the address it went to', () => {
    renderCard('PENDING', false);

    expect(screen.getByText('Sam')).toBeTruthy();
    expect(screen.getByText('sam@example.com')).toBeTruthy();
  });

  it.each<[string, InviteStatus, boolean, boolean]>([
    ['pending, allowed', 'PENDING', true, true],
    ['pending, not allowed', 'PENDING', false, false],
    ['accepted, allowed', 'ACCEPTED', true, false],
  ])(
    'offers to withdraw only a pending invite the viewer may: %s',
    (_, status, canRevoke, offered) => {
      renderCard(status, canRevoke);

      expect(!!screen.queryByLabelText(t('a11y.revokeInvite'))).toBe(offered);
    },
  );

  it.each<[InviteStatus, string, string]>([
    ['PENDING', 'Invited', 'warning'],
    ['ACCEPTED', 'Accepted', 'success'],
    ['DECLINED', 'Declined', 'danger'],
    ['EXPIRED', 'Expired', 'tertiary'],
  ])(
    'colours the %s status through tone, not a style',
    (status, label, tone) => {
      renderCard(status, false);

      const statusText = screen
        .UNSAFE_getAllByType(Text)
        .find(node => node.props.children === label);
      expect(statusText?.props.tone).toBe(tone);
      expect(statusText?.props.style).toBeUndefined();
    },
  );
});
