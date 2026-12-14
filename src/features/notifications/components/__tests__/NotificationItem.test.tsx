import React from 'react';
import { render, screen, userEvent } from '@testing-library/react-native';
import { NotificationItem } from '../NotificationItem';
import type { Notification } from '#features/notifications/domain/notification';

jest.mock('#components/atoms/Icon', () => {
  const R = require('react');
  const RN = require('react-native');
  return {
    Icon: ({ name }: { name: string }) =>
      R.createElement(RN.Text, { testID: `icon-${name}` }, name),
  };
});

jest.mock('#utils/dateUtils', () => ({
  ...jest.requireActual<typeof import('#utils/dateUtils')>('#utils/dateUtils'),
  safeParseDate: jest.fn(() => new Date('2026-03-01T12:00:00Z')),
}));

jest.mock('date-fns/formatDistanceToNow', () => ({
  formatDistanceToNow: jest.fn(() => '1 day ago'),
}));

// The server's English title and message ride along, as they do on the wire.
const SERVER_TITLE = 'You have a new Home Invitation';
const SERVER_MESSAGE = 'Alice invited you to join "The Smiths"';

const makeNotification = (overrides?: Partial<Notification>): Notification => ({
  id: 'notif-1',
  type: 'HOME_INVITATION',
  notificationCategory: 'HOME',
  priority: 'NORMAL',
  isAuthoredContent: false,
  title: SERVER_TITLE,
  message: SERVER_MESSAGE,
  data: {
    kind: 'homeInvitation',
    homeName: 'The Smiths',
    inviterName: 'Alice',
    inviteId: 'invite-1',
    token: 'token-1',
  },
  isTest: false,
  details: null,
  sentAt: '2026-03-01T12:00:00Z',
  sourceId: null,
  pantryItemId: null,
  isRead: false,
  action: 'ACCEPT_HOME_INVITE',
  ...overrides,
});

describe('NotificationItem', () => {
  const defaultProps = {
    notification: makeNotification(),
    onPress: jest.fn(),
    onDismiss: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders the title built from the notification type', () => {
    render(<NotificationItem {...defaultProps} />);
    expect(screen.getByText('Home invitation')).toBeTruthy();
  });

  it('renders the message built from the names in its data', () => {
    render(<NotificationItem {...defaultProps} />);
    expect(
      screen.getByText('Alice invited you to join The Smiths'),
    ).toBeTruthy();
  });

  it("never renders the server's English title or message", () => {
    render(<NotificationItem {...defaultProps} />);
    expect(screen.queryByText(SERVER_TITLE)).toBeNull();
    expect(screen.queryByText(SERVER_MESSAGE)).toBeNull();
  });

  // Unread is drawn only as an icon colour and a tint, so the row says it.
  it('tells a screen reader an unread notification is unread', () => {
    render(<NotificationItem {...defaultProps} />);
    expect(
      screen.getByRole('button', {
        name: 'Unread, Home invitation, Alice invited you to join The Smiths, 1 day ago',
      }),
    ).toBeOnTheScreen();
  });

  it('reads a read notification without the unread mark', () => {
    render(
      <NotificationItem
        {...defaultProps}
        notification={makeNotification({ isRead: true })}
      />,
    );
    expect(
      screen.getByRole('button', {
        name: 'Home invitation, Alice invited you to join The Smiths, 1 day ago',
      }),
    ).toBeOnTheScreen();
  });

  it('renders formatted timestamp', () => {
    render(<NotificationItem {...defaultProps} />);
    expect(screen.getByText('1 day ago')).toBeTruthy();
  });

  it('calls onPress with notification when pressed', async () => {
    const user = userEvent.setup();
    render(<NotificationItem {...defaultProps} />);
    await user.press(screen.getByText('Home invitation'));
    expect(defaultProps.onPress).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'notif-1' }),
    );
  });

  it('renders dismiss button when onDismiss is provided', () => {
    render(<NotificationItem {...defaultProps} />);
    expect(screen.getByTestId('icon-close')).toBeTruthy();
  });

  it('does not render dismiss button when onDismiss is not provided', () => {
    render(
      <NotificationItem
        notification={makeNotification()}
        onPress={jest.fn()}
      />,
    );
    expect(screen.queryByTestId('icon-close')).toBeNull();
  });

  it('calls onDismiss with notification id when dismiss is pressed', async () => {
    const user = userEvent.setup();
    render(<NotificationItem {...defaultProps} />);
    await user.press(screen.getByTestId('icon-close'));
    expect(defaultProps.onDismiss).toHaveBeenCalledWith('notif-1');
  });
});
