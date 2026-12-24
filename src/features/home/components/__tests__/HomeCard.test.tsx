import React from 'react';
import { screen, userEvent } from '@testing-library/react-native';
import { translateIn } from '#i18n';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { HomeCard } from '../HomeCard';

const t = translateIn('home');

type CardProps = React.ComponentProps<typeof HomeCard>;

/** My Kitchen, with one pantry; Bob joins the signed-in person unless alone. */
function renderCard(props: Partial<CardProps> = {}, { alone = false } = {}) {
  return renderOnDevice(
    <HomeCard
      homeId="home-1"
      isDefault={false}
      isCurrent
      canInvite
      onPress={jest.fn()}
      onSetDefault={jest.fn()}
      onInvite={jest.fn()}
      {...props}
    />,
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aHome({
          id: 'home-1',
          name: 'My Kitchen',
          pantries: ['pantry-1'],
          members: alone ? [] : [{ userId: 'user-2', name: 'Bob' }],
        }),
      ],
    },
  );
}

describe('HomeCard', () => {
  it('names the home, its people, and how many people and pantries it has', () => {
    renderCard();

    expect(screen.getByText('My Kitchen')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText(t('homeDetail.youLabel'))).toBeTruthy();
    expect(screen.getByText(/2 members/)).toBeTruthy();
    expect(screen.getByText(/1 pantry/)).toBeTruthy();
  });

  it('counts one person in the singular', () => {
    renderCard({}, { alone: true });

    expect(screen.getByText(/1 member\b/)).toBeTruthy();
  });

  // Where the badge sits on the default home, another home offers the star.
  it('offers a star to make another home the default, without text', async () => {
    const onSetDefault = jest.fn();
    renderCard({ onSetDefault });

    expect(screen.queryByText('Default')).toBeNull();
    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.setDefault')));

    expect(onSetDefault).toHaveBeenCalledWith('home-1');
    expect(screen.queryByText(t('labels.setDefault'))).toBeNull();
  });

  it('badges the default home, and offers it no star', () => {
    renderCard({ isDefault: true });

    expect(screen.getByText('Default')).toBeTruthy();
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

  it('invites to the home whoever may, and nobody else', async () => {
    const onInvite = jest.fn();
    const { unmount } = renderCard({ onInvite });

    await userEvent
      .setup()
      .press(screen.getByLabelText(t('labels.inviteMemberToHome')));
    expect(onInvite).toHaveBeenCalledWith('home-1');
    unmount();

    renderCard({ canInvite: false });
    expect(screen.queryByLabelText(t('labels.inviteMemberToHome'))).toBeNull();
  });
});
