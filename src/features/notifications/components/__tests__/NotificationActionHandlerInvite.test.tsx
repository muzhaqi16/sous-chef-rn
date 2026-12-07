'use no memo';
// `removeNotification` reaches the server, so closing the modal must never call
// it: an invite the user only read stays in their feed on every device. An
// invite whose token is gone is shown as un-actionable instead of removed.

import React from 'react';
import { act } from '@testing-library/react-native';
import {
  renderWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import {
  NotificationCategory,
  NotificationType,
  Priority,
} from '#graphql/generated/schemaTypes';
import type {
  Notification as NotificationItem,
  NotificationData,
} from '#features/notifications/domain/notification';
import { NotificationActionHandler } from '../NotificationActionHandler';

jest.mock('#hooks/navigation/useAppNavigation');

jest.mock('#store/useAppStore', () => ({
  useAppStore: Object.assign(
    <T,>(selector: (state: { setHomeAndPantry: jest.Mock }) => T): T =>
      selector({ setHomeAndPantry: jest.fn() }),
    { getState: () => ({}), setState: jest.fn(), subscribe: jest.fn() },
  ),
}));

const mockRemoveNotification = jest.fn();
jest.mock('#features/notifications/hooks/useNotificationActionData', () => ({
  useNotificationActionData: () => ({
    removeNotification: (...args: unknown[]) => mockRemoveNotification(...args),
  }),
}));

jest.mock('#features/pantry/ui/StockCheckSheet', () => ({
  StockCheckSheet: () => null,
}));
// The reminder path reads it; this store stub holds no user to read flags for.
jest.mock('#hooks/settings/useFeatureFlag', () => ({
  useFeatureFlag: () => true,
}));

let capturedClose: (() => void) | null = null;
jest.mock(
  '#features/notifications/components/InvitationAcceptanceModal',
  () => ({
    InvitationAcceptanceModal: ({ onClose }: { onClose: () => void }) => {
      capturedClose = onClose;
      return null;
    },
  }),
);

const smithInvite = (token: string): NotificationData => ({
  __typename: 'HomeInvitationNotificationData',
  homeName: 'Smith',
  inviterName: 'Ada',
  inviteId: 'invite-1',
  token,
});

// The row's own type's data, which names no invitation.
const noInvite: NotificationData = {
  __typename: 'ExpiryReminderNotificationData',
  itemName: 'Milk',
  daysUntilExpiry: 2,
  expiresOn: null,
  isMultiBatch: false,
  batchOpenedAt: null,
  batchAddedAt: null,
};

const inviteNotification = (data: NotificationData): NotificationItem => ({
  id: 'n-invite',
  type: NotificationType.ExpiryReminder,
  isAuthoredContent: false,
  category: NotificationCategory.Pantry,
  priority: Priority.Normal,
  data,
  isTest: false,
  details: null,
  sentAt: '2026-07-01T00:00:00Z',
  title: null,
  message: null,
  pantryItemId: null,
  isRead: false,
  action: 'ACCEPT_HOME_INVITE',
  sourceId: 'invite-1',
});

type HandlerProps = {
  handleNotificationAction: (notification: NotificationItem) => void;
};

function renderHandler(operationMocks: MockedResponse[] = []) {
  let captured: HandlerProps | null = null;
  renderWithApollo(
    <NotificationActionHandler>
      {props => {
        captured = props;
        return <></>;
      }}
    </NotificationActionHandler>,
    { operationMocks },
  );
  return () => captured!;
}

beforeEach(() => {
  jest.clearAllMocks();
  capturedClose = null;
});

describe('closing the invitation modal', () => {
  // The close control and the Android back button are the same `onClose` prop,
  // so one case covers both affordances.
  it('leaves an un-actionable invite in the feed', async () => {
    const getActions = renderHandler();

    await act(async () => {
      getActions().handleNotificationAction(
        inviteNotification(smithInvite('')),
      );
    });
    await act(async () => {
      capturedClose?.();
    });

    expect(mockRemoveNotification).not.toHaveBeenCalled();
  });

  it('leaves an invite that can still be accepted in the feed', async () => {
    const getActions = renderHandler();

    await act(async () => {
      getActions().handleNotificationAction(
        inviteNotification(smithInvite('invite-token')),
      );
    });
    await act(async () => {
      capturedClose?.();
    });

    expect(mockRemoveNotification).not.toHaveBeenCalled();
  });

  it('deletes nothing when there is no invitation at all', async () => {
    const getActions = renderHandler();

    await act(async () => {
      getActions().handleNotificationAction(inviteNotification(noInvite));
    });
    await act(async () => {
      capturedClose?.();
    });

    expect(mockRemoveNotification).not.toHaveBeenCalled();
  });

  it('reopens the same invite after it was closed', async () => {
    const getActions = renderHandler();
    const invite = inviteNotification(smithInvite('invite-token'));

    await act(async () => {
      getActions().handleNotificationAction(invite);
    });
    await act(async () => {
      capturedClose?.();
    });
    await act(async () => {
      getActions().handleNotificationAction(invite);
    });

    expect(mockRemoveNotification).not.toHaveBeenCalled();
    expect(capturedClose).not.toBeNull();
  });
});
