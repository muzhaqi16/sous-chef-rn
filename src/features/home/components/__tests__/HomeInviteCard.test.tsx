import React from 'react';
import { screen } from '@testing-library/react-native';
import type { HomeInvite, InviteStatus } from '#entities/home/domain/home';
import { translateIn } from '#i18n';
import { lightTheme } from '#theme/themes';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { HomeInviteCard } from '../HomeInviteCard';

const t = translateIn('home');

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
    ['PENDING', 'Invited', lightTheme.colors.warning],
    ['ACCEPTED', 'Accepted', lightTheme.colors.success],
    ['DECLINED', 'Declined', lightTheme.colors.danger],
    ['EXPIRED', 'Expired', lightTheme.colors.textTertiary],
  ])('paints the %s status in its tone', (status, label, color) => {
    renderCard(status, false);

    expect(screen.getByText(label)).toHaveStyle({ color });
  });
});
