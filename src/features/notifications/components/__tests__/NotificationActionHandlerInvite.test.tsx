// Removing a notification reaches the server, so closing an invite must never
// do it: an invite the person only read stays in their feed on every device.
import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import { Text } from '#components/atoms/Text';
import { translateIn } from '#i18n';
import {
  aNotification,
  type StatedNotificationData,
} from '#/test-utils/builders/notification';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Notification } from '#features/notifications/domain/notification';
import { DeleteNotificationDocument } from '#features/notifications/graphql/notificationMutations.generated';
import { useHeldNotification } from '#features/notifications/offline/notificationData';
import { NotificationActionHandler } from '../NotificationActionHandler';

const t = translateIn('notifications');

const smithInvite = (token: string): StatedNotificationData => ({
  kind: 'homeInvitation',
  homeName: 'Smith',
  inviterName: 'Ada',
  inviteId: 'invite-1',
  token,
});

// Data of another kind, which names no invitation.
const noInvite: StatedNotificationData = {
  kind: 'expiryReminder',
  itemName: 'Milk',
  daysUntilExpiry: 2,
  expiresOn: null,
  isMultiBatch: false,
  batchOpenedAt: null,
  batchAddedAt: null,
};

const inviteNotification = (data: StatedNotificationData): Notification => ({
  id: 'n-invite',
  type: 'HOME_INVITATION',
  isAuthoredContent: false,
  notificationCategory: 'HOME',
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

/** Whether the device still holds the invite's notification. */
function StillHeld() {
  return useHeldNotification('n-invite') ? <Text role="body">held</Text> : null;
}

/**
 * The handler over the invite's notification as the device holds it, and a
 * tap on `notification` as the feed sends it.
 */
const openHandler = (data: StatedNotificationData) => {
  const server = new EdgeServer();
  let actOn: (tapped: Notification) => void = () => undefined;
  renderOnDevice(
    <>
      <NotificationActionHandler>
        {props => {
          actOn = props.handleNotificationAction;
          return <></>;
        }}
      </NotificationActionHandler>
      <StillHeld />
    </>,
    {
      seed: [
        aNotification({
          id: 'n-invite',
          type: 'HOME_INVITATION',
          category: 'HOME',
          data,
          sourceId: 'invite-1',
        }),
      ],
      link: server.link,
    },
  );
  return {
    server,
    tap: (notification: Notification) =>
      act(() => {
        actOn(notification);
      }),
  };
};

const close = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.close')));

describe('closing an invite', () => {
  it.each([
    ['one that can still be accepted', smithInvite('invite-token')],
    ['one whose token is gone', smithInvite('')],
    ['one naming no invitation', noInvite],
  ])('leaves %s in the feed', async (_, data) => {
    const { server, tap } = openHandler(data);

    tap(inviteNotification(data));
    await close();

    expect(screen.getByText('held')).toBeTruthy();
    expect(server.requestsFor(DeleteNotificationDocument)).toEqual([]);
  });

  it('opens the same invite again after it was closed', async () => {
    const data = smithInvite('invite-token');
    const { tap } = openHandler(data);
    const invite = inviteNotification(data);

    tap(invite);
    await close();
    tap(invite);

    expect(
      screen.getByText(t('labels.invitedBy', { name: 'Ada' })),
    ).toBeVisible();
  });
});
