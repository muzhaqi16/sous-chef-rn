// Removing a notification reaches the server, so closing an invite must never
// do it: an invite the person only read stays in their feed on every device.
import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { t } from '#i18n';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type {
  Notification,
  NotificationData,
} from '#features/notifications/domain/notification';
import { DeleteNotificationDocument } from '#features/notifications/graphql/notificationMutations.generated';
import { NotificationActionHandler } from '../NotificationActionHandler';

jest.mock('#hooks/navigation/useAppNavigation');

const smithInvite = (token: string): NotificationData => ({
  __typename: 'HomeInvitationNotificationData',
  homeName: 'Smith',
  inviterName: 'Ada',
  inviteId: 'invite-1',
  token,
});

// Data of another kind, which names no invitation.
const noInvite: NotificationData = {
  __typename: 'ExpiryReminderNotificationData',
  itemName: 'Milk',
  daysUntilExpiry: 2,
  expiresOn: null,
  isMultiBatch: false,
  batchOpenedAt: null,
  batchAddedAt: null,
};

const inviteNotification = (data: NotificationData): Notification => ({
  id: 'n-invite',
  type: 'HOME_INVITATION',
  isAuthoredContent: false,
  category: 'HOME',
  priority: 'NORMAL',
  data,
  isTest: false,
  details: null,
  title: null,
  message: null,
  sourceId: 'invite-1',
  pantryItemId: null,
  sentAt: '2026-07-01T00:00:00Z',
  isRead: false,
  action: 'ACCEPT_HOME_INVITE',
});

/** The handler, and a tap on `notification` as the feed sends it. */
const openHandler = () => {
  const server = new EdgeServer();
  let actOn: (tapped: Notification) => void = () => undefined;
  renderOnDevice(
    <NotificationActionHandler>
      {props => {
        actOn = props.handleNotificationAction;
        return <></>;
      }}
    </NotificationActionHandler>,
    { link: server.link },
  );
  return {
    server,
    tap: (notification: Notification) =>
      act(() => {
        actOn(notification);
      }),
  };
};

const close = () => fireEvent.press(screen.getByLabelText(t('labels.close')));

describe('closing an invite', () => {
  it.each([
    ['one that can still be accepted', smithInvite('invite-token')],
    ['one whose token is gone', smithInvite('')],
    ['one naming no invitation', noInvite],
  ])('leaves %s in the feed', (_, data) => {
    const { server, tap } = openHandler();

    tap(inviteNotification(data));
    close();

    expect(server.requestsFor(DeleteNotificationDocument)).toEqual([]);
  });

  it('opens the same invite again after it was closed', () => {
    const { tap } = openHandler();
    const invite = inviteNotification(smithInvite('invite-token'));

    tap(invite);
    close();
    tap(invite);

    expect(
      screen.getByText(t('labels.invitedBy', { name: 'Ada' })),
    ).toBeVisible();
  });
});
